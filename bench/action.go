package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/isucon/isucandar/agent"
)

type question struct {
	ID        string `json:"id"`
	Body      string `json:"body"`
	Votes     int    `json:"votes"`
	Answered  bool   `json:"answered"`
	CreatedAt int64  `json:"createdAt"`
}

// user is one browser: its own agent and anonymous voter id.
type user struct {
	api    *agent.Agent
	events *agent.Agent
	voter  string
}

func newUser(target, voter string) *user {
	return &user{api: newAgent(target, 5*time.Second), events: newAgent(target, 0), voter: voter}
}

func newAgent(base string, timeout time.Duration) *agent.Agent {
	a, err := agent.NewAgent(
		agent.WithBaseURL(base),
		agent.WithDefaultTransport(),
		agent.WithNoCache(),
		agent.WithTimeout(timeout),
	)
	if err != nil {
		panic(err)
	}
	return a
}

func (u *user) ask(ctx context.Context, id, body string) error {
	return u.send(ctx, http.MethodPost, "/api/questions", map[string]string{"id": id, "body": body}, "")
}

func (u *user) vote(ctx context.Context, id string) error {
	return u.send(ctx, http.MethodPut, "/api/questions/"+id+"/vote", nil, "")
}

func (u *user) unvote(ctx context.Context, id string) error {
	return u.send(ctx, http.MethodDelete, "/api/questions/"+id+"/vote", nil, "")
}

func (u *user) answer(ctx context.Context, id, token string) error {
	return u.send(ctx, http.MethodPost, "/api/questions/"+id+"/answer", nil, token)
}

func (u *user) initialize(ctx context.Context, token string) error {
	return u.send(ctx, http.MethodPost, "/api/initialize", nil, token)
}

func (u *user) list(ctx context.Context) ([]question, error) {
	req, err := u.api.GET("/api/questions")
	if err != nil {
		return nil, err
	}
	res, err := u.api.Do(ctx, req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, statusError(res.StatusCode)
	}
	var list []question
	if err := json.NewDecoder(res.Body).Decode(&list); err != nil {
		return nil, err
	}
	return list, checkOrder(list)
}

func (u *user) send(ctx context.Context, method, path string, body any, token string) error {
	var r io.Reader
	if body != nil {
		data, _ := json.Marshal(body)
		r = bytes.NewReader(data)
	}
	req, err := u.api.NewRequest(method, path, r)
	if err != nil {
		return err
	}
	req.Header.Set("content-type", "application/json")
	req.Header.Set("x-voter-id", u.voter)
	if token != "" {
		req.Header.Set("authorization", "Bearer "+token)
	}
	res, err := u.api.Do(ctx, req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	io.Copy(io.Discard, res.Body)
	if res.StatusCode >= 300 {
		return statusError(res.StatusCode)
	}
	return nil
}

// listen opens the event stream and reads it without parsing, like an idle phone.
// With first set, it returns after the first event.
func (u *user) listen(ctx context.Context, first bool) error {
	req, err := u.events.GET("/api/events")
	if err != nil {
		return err
	}
	res, err := u.events.Do(ctx, req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return statusError(res.StatusCode)
	}
	if !first {
		_, err = io.Copy(io.Discard, res.Body)
		return err
	}
	r := bufio.NewReader(res.Body)
	sawData := false
	for {
		line, err := r.ReadSlice('\n')
		if err != nil && err != bufio.ErrBufferFull {
			return err
		}
		if bytes.HasPrefix(line, []byte("data: [")) {
			sawData = true
		}
		if sawData && len(bytes.TrimSpace(line)) == 0 {
			return nil
		}
	}
}

// stream reads events until handle returns false. kind is "snapshot" or "patch".
func (u *user) stream(ctx context.Context, handle func(kind string, list []question) bool) error {
	req, err := u.events.GET("/api/events")
	if err != nil {
		return err
	}
	res, err := u.events.Do(ctx, req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return statusError(res.StatusCode)
	}
	r := bufio.NewReader(res.Body)
	kind, data := "snapshot", ""
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return err
		}
		line = strings.TrimRight(line, "\r\n")
		switch {
		case strings.HasPrefix(line, "event: "):
			kind = strings.TrimPrefix(line, "event: ")
		case strings.HasPrefix(line, "data: "):
			data += strings.TrimPrefix(line, "data: ")
		case line == "" && data != "":
			var list []question
			if err := json.Unmarshal([]byte(data), &list); err != nil {
				return fmt.Errorf("bad %s event: %w", kind, err)
			}
			if kind == "message" {
				kind = "snapshot"
			}
			if kind == "snapshot" {
				if err := checkOrder(list); err != nil {
					return err
				}
			}
			if !handle(kind, list) {
				return nil
			}
			kind, data = "snapshot", ""
		}
	}
}

// board is what one phone currently shows, built from snapshots and patches.
type board struct {
	mu    sync.Mutex
	votes map[string]int
	ready chan struct{}
	once  sync.Once
}

func newBoard() *board { return &board{votes: map[string]int{}, ready: make(chan struct{})} }

func (b *board) apply(kind string, list []question) {
	b.mu.Lock()
	if kind == "snapshot" {
		b.votes = make(map[string]int, len(list))
	}
	for _, q := range list {
		b.votes[q.ID] = q.Votes
	}
	b.mu.Unlock()
	b.once.Do(func() { close(b.ready) })
}

// waitFor polls until ok holds for the board or the deadline passes.
func (b *board) waitFor(ctx context.Context, deadline time.Time, ok func(votes map[string]int) bool) bool {
	for time.Now().Before(deadline) && ctx.Err() == nil {
		b.mu.Lock()
		done := ok(b.votes)
		b.mu.Unlock()
		if done {
			return true
		}
		time.Sleep(10 * time.Millisecond)
	}
	return false
}

func (u *user) watch(ctx context.Context, b *board) {
	for ctx.Err() == nil {
		u.stream(ctx, func(kind string, list []question) bool {
			b.apply(kind, list)
			return true
		})
	}
}

// checkOrder: unanswered first, then votes high to low, then oldest first.
func checkOrder(list []question) error {
	for i := 1; i < len(list); i++ {
		a, b := list[i-1], list[i]
		if a.Answered != b.Answered {
			if a.Answered {
				return critical("list out of order at position %d (answered before unanswered)", i)
			}
			continue
		}
		if a.Votes < b.Votes || a.Votes == b.Votes && a.CreatedAt > b.CreatedAt {
			return critical("list out of order at position %d", i)
		}
	}
	return nil
}

type statusError int

func (s statusError) Error() string { return fmt.Sprintf("HTTP %d", int(s)) }

func isStatus(err error) bool {
	var s statusError
	return errors.As(err, &s)
}

func hasStatus(err error, code int) bool {
	var s statusError
	return errors.As(err, &s) && int(s) == code
}
