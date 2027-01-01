package main

import (
	"context"
	"fmt"
	"math/rand/v2"
	"sync"
	"time"

	"github.com/isucon/isucandar"
	"github.com/isucon/isucandar/failure"
	"github.com/isucon/isucandar/score"
	"github.com/isucon/isucandar/worker"
)

const (
	// Scored: a post or vote that reached a connected phone within reflectLimit.
	tagPost score.ScoreTag = "post"
	tagVote score.ScoreTag = "vote"
	// Not scored, counted for the report.
	tagBrowse    score.ScoreTag = "browse"
	tagReconnect score.ScoreTag = "reconnect"
	// Every failed request costs a point.
	tagError score.ScoreTag = "error"

	ErrCritical failure.StringCode = "critical"

	hotQuestions = 3
	reflectLimit = 2 * time.Second
)

var weights = map[score.ScoreTag]int64{tagPost: 5, tagVote: 1, tagError: -1}

type load struct{ browsers, voters, reconnectors, listeners int32 }

var loads = map[string]load{
	"browse":    {browsers: 40, voters: 2, reconnectors: 0, listeners: 50},
	"hotvote":   {browsers: 5, voters: 40, reconnectors: 0, listeners: 50},
	"reconnect": {browsers: 5, voters: 2, reconnectors: 40, listeners: 50},
	"mixed":     {browsers: 20, voters: 20, reconnectors: 10, listeners: 50},
}

type Scenario struct {
	target, token string
	load          load
	phone         *board

	pending   sync.WaitGroup
	mu        sync.Mutex
	rng       *rand.Rand
	baseline  map[string]int
	ids       []string
	hot       []string
	posted    []string
	confirmed map[string]int
	// unsure: timed out, may have landed.
	unsure  map[string]int
	late    map[score.ScoreTag]int
	latency map[score.ScoreTag][]time.Duration
}

func newScenario(target, token string, l load, seed uint64) *Scenario {
	return &Scenario{
		target: target, token: token, load: l,
		phone:     newBoard(),
		rng:       rand.New(rand.NewPCG(seed, 0)),
		confirmed: map[string]int{},
		unsure:    map[string]int{},
		late:      map[score.ScoreTag]int{},
		latency:   map[score.ScoreTag][]time.Duration{},
	}
}

func (s *Scenario) newUser() *user { return newUser(s.target, s.uuid()) }

func (s *Scenario) Prepare(ctx context.Context, step *isucandar.BenchmarkStep) error {
	for tag, w := range weights {
		step.Result().Score.Set(tag, w)
	}
	host := s.newUser()
	for _, run := range []func() error{
		func() error { return host.initialize(ctx, s.token) },
		func() error { return s.checkConsistency(ctx) },
		func() error { return host.initialize(ctx, s.token) },
	} {
		if err := run(); err != nil {
			return err
		}
	}
	list, err := host.list(ctx)
	if err != nil {
		return err
	}
	s.baseline = map[string]int{}
	for _, q := range list {
		s.baseline[q.ID] = q.Votes
		if !q.Answered {
			s.ids = append(s.ids, q.ID)
		}
	}
	s.hot = s.ids[:hotQuestions]
	return nil
}

func (s *Scenario) Load(ctx context.Context, step *isucandar.BenchmarkStep) error {
	var wg sync.WaitGroup
	run := func(n int32, f worker.WorkerFunc, loop bool) {
		// isucandar treats parallelism 0 as unlimited, so skip empty workers.
		if n == 0 {
			return
		}
		opt := worker.WithLoopCount(n)
		if loop {
			opt = worker.WithInfinityLoop()
		}
		w, err := worker.NewWorker(f, opt, worker.WithMaxParallelism(n))
		if err != nil {
			panic(err)
		}
		wg.Go(func() { w.Process(ctx) })
	}

	// Audience phones stay connected for the whole run; one of them is watched.
	run(1, func(ctx context.Context, _ int) { s.newUser().watch(ctx, s.phone) }, false)
	run(s.load.listeners, func(ctx context.Context, _ int) {
		u := s.newUser()
		for ctx.Err() == nil {
			u.listen(ctx, false)
		}
	}, false)
	select {
	case <-s.phone.ready:
	case <-ctx.Done():
	}

	run(s.load.browsers, func(ctx context.Context, _ int) { s.browse(ctx, step) }, true)
	run(s.load.voters, func(ctx context.Context, _ int) { s.vote(ctx, step) }, true)
	run(s.load.reconnectors, func(ctx context.Context, _ int) { s.reconnect(ctx, step) }, true)
	run(1, func(ctx context.Context, _ int) { s.post(ctx, step) }, true)
	wg.Wait()
	s.pending.Wait()
	return nil
}

func (s *Scenario) Validation(ctx context.Context, step *isucandar.BenchmarkStep) error {
	list, err := s.newUser().list(ctx)
	if err != nil {
		return failure.NewError(ErrCritical, err)
	}
	found := map[string]int{}
	for _, q := range list {
		found[q.ID] = q.Votes
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for id, base := range s.baseline {
		low, high := base+s.confirmed[id], base+s.confirmed[id]+s.unsure[id]
		if v, ok := found[id]; !ok || v < low || v > high {
			step.AddError(critical("question %s has %d votes, expected %d..%d", id, v, low, high))
		}
	}
	for _, id := range s.posted {
		if _, ok := found[id]; !ok {
			step.AddError(critical("posted question %s is missing", id))
		}
	}
	return nil
}

func (s *Scenario) browse(ctx context.Context, step *isucandar.BenchmarkStep) {
	start := time.Now()
	_, err := s.newUser().list(ctx)
	s.record(ctx, step, tagBrowse, start, err)
}

func (s *Scenario) reconnect(ctx context.Context, step *isucandar.BenchmarkStep) {
	start := time.Now()
	rctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	s.record(ctx, step, tagReconnect, start, s.newUser().listen(rctx, true))
}

// Each voter double-taps and moves on; the vote scores once it shows on the watched phone.
func (s *Scenario) vote(ctx context.Context, step *isucandar.BenchmarkStep) {
	u := s.newUser()
	s.mu.Lock()
	qid := s.hot[s.rng.IntN(len(s.hot))]
	if s.rng.IntN(10) == 0 {
		qid = s.ids[s.rng.IntN(len(s.ids))]
	}
	s.mu.Unlock()

	start := time.Now()
	errs := make([]error, 2)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() { errs[i] = u.vote(ctx, qid) })
	}
	wg.Wait()

	s.mu.Lock()
	landed := errs[0] == nil || errs[1] == nil
	switch {
	case landed:
		s.confirmed[qid]++
	case !isStatus(errs[0]) || !isStatus(errs[1]):
		s.unsure[qid]++
	}
	target := s.baseline[qid] + s.confirmed[qid]
	s.mu.Unlock()
	if !landed {
		s.record(ctx, step, tagVote, start, errs[0])
		return
	}
	s.checkLater(ctx, step, tagVote, start, func(v map[string]int) bool { return v[qid] >= target })
}

func (s *Scenario) post(ctx context.Context, step *isucandar.BenchmarkStep) {
	id := s.uuid()
	start := time.Now()
	if err := s.newUser().ask(ctx, id, "Live question "+id[:8]); err != nil {
		s.record(ctx, step, tagPost, start, err)
		return
	}
	s.mu.Lock()
	s.posted = append(s.posted, id)
	s.mu.Unlock()
	s.checkLater(ctx, step, tagPost, start, func(v map[string]int) bool { _, ok := v[id]; return ok })
	time.Sleep(200 * time.Millisecond)
}

// checkLater scores the operation once it shows on the watched phone, without blocking the caller.
func (s *Scenario) checkLater(ctx context.Context, step *isucandar.BenchmarkStep, tag score.ScoreTag, start time.Time, ok func(map[string]int) bool) {
	s.pending.Go(func() { s.delivered(ctx, step, tag, start, ok) })
}

func (s *Scenario) delivered(ctx context.Context, step *isucandar.BenchmarkStep, tag score.ScoreTag, start time.Time, ok func(map[string]int) bool) {
	// Counted from when the user pressed the button, not from the response.
	if s.phone.waitFor(ctx, start.Add(reflectLimit), ok) {
		s.record(ctx, step, tag, start, nil)
	} else if ctx.Err() == nil {
		s.mu.Lock()
		s.late[tag]++
		s.mu.Unlock()
	}
}

func (s *Scenario) record(ctx context.Context, step *isucandar.BenchmarkStep, tag score.ScoreTag, start time.Time, err error) {
	// Cut off by the end of the run.
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		if !failure.IsCode(err, ErrCritical) {
			err = failure.NewError(failure.StringCode(tag), err)
			step.AddScore(tagError)
		}
		step.AddError(err)
		return
	}
	step.AddScore(tag)
	s.mu.Lock()
	s.latency[tag] = append(s.latency[tag], time.Since(start))
	s.mu.Unlock()
}

func (s *Scenario) latencies(tag score.ScoreTag) []time.Duration {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]time.Duration{}, s.latency[tag]...)
}

func (s *Scenario) uuid() string {
	var b [16]byte
	s.mu.Lock()
	for i := range b {
		b[i] = byte(s.rng.Uint32())
	}
	s.mu.Unlock()
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:])
}

func (s *Scenario) lateCount(tag score.ScoreTag) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.late[tag]
}
