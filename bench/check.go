package main

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/isucon/isucandar/failure"
)

const (
	sampleQuestions = 2_000
	sampleVotes     = 20_000
)

func critical(format string, args ...any) error {
	return failure.NewError(ErrCritical, fmt.Errorf(format, args...))
}

// checkConsistency runs once before the load. Any failure ends the run.
func (s *Scenario) checkConsistency(ctx context.Context) error {
	host := s.newUser()
	list, err := host.list(ctx)
	if err != nil {
		return critical("GET /api/questions: %v", err)
	}
	total := 0
	for _, q := range list {
		total += q.Votes
	}
	if len(list) != sampleQuestions || total != sampleVotes {
		return critical("after initialize: %d questions and %d votes, want %d and %d", len(list), total, sampleQuestions, sampleVotes)
	}

	phone := newBoard()
	sctx, stop := context.WithCancel(ctx)
	defer stop()
	go s.newUser().watch(sctx, phone)
	select {
	case <-phone.ready:
	case <-time.After(5 * time.Second):
		return critical("GET /api/events: no list within 5s of connecting")
	}

	id, alice, bob := s.uuid(), s.newUser(), s.newUser()
	steps := []struct {
		name string
		err  error
		want int
	}{
		{"post an empty question", alice.ask(ctx, s.uuid(), "   "), 400},
		{"post a 281-character question", alice.ask(ctx, s.uuid(), strings.Repeat("x", 281)), 400},
		{"post a question", alice.ask(ctx, id, "Consistency check"), 0},
		{"post the same id again", alice.ask(ctx, id, "Consistency check"), 0},
		{"vote", bob.vote(ctx, id), 0},
		{"vote again from the same browser", bob.vote(ctx, id), 0},
	}
	for _, st := range steps {
		if (st.want == 0 && st.err != nil) || (st.want != 0 && !hasStatus(st.err, st.want)) {
			return critical("%s: got %v, want %s", st.name, st.err, statusName(st.want))
		}
	}
	if err := expectVotes(ctx, host, id, 1, "after voting twice from the same browser"); err != nil {
		return err
	}
	if !phone.waitFor(ctx, time.Now().Add(reflectLimit), func(v map[string]int) bool { c, ok := v[id]; return ok && c == 1 }) {
		return critical("a new question with 1 vote did not reach a connected phone within %s", reflectLimit)
	}
	if err := bob.unvote(ctx, id); err != nil {
		return critical("remove vote: %v", err)
	}
	if err := bob.unvote(ctx, id); err != nil {
		return critical("remove vote again: %v", err)
	}
	if err := expectVotes(ctx, host, id, 0, "after removing the vote twice"); err != nil {
		return err
	}
	if !phone.waitFor(ctx, time.Now().Add(reflectLimit), func(v map[string]int) bool { return v[id] == 0 }) {
		return critical("removing a vote did not reach a connected phone within %s", reflectLimit)
	}

	more := []struct {
		name string
		err  error
		want int
	}{
		{"mark answered without the host token", alice.answer(ctx, id, ""), 401},
		{"mark answered as host", host.answer(ctx, id, s.token), 0},
		{"vote on an answered question", bob.vote(ctx, id), 409},
		{"vote on an unknown question", bob.vote(ctx, s.uuid()), 404},
	}
	for _, st := range more {
		if (st.want == 0 && st.err != nil) || (st.want != 0 && !hasStatus(st.err, st.want)) {
			return critical("%s: got %v, want %s", st.name, st.err, statusName(st.want))
		}
	}
	list, err = host.list(ctx)
	if err != nil {
		return critical("GET /api/questions: %v", err)
	}
	for _, q := range list {
		if q.ID == id && (!q.Answered || q.Votes != 0) {
			return critical("question %s should be answered with 0 votes, got answered=%v votes=%d", id, q.Answered, q.Votes)
		}
	}
	return nil
}

func expectVotes(ctx context.Context, u *user, id string, want int, when string) error {
	list, err := u.list(ctx)
	if err != nil {
		return critical("GET /api/questions: %v", err)
	}
	for _, q := range list {
		if q.ID == id {
			if q.Votes != want {
				return critical("%s: question has %d votes, want %d", when, q.Votes, want)
			}
			return nil
		}
	}
	return critical("%s: question %s is missing", when, id)
}

func statusName(code int) string {
	if code == 0 {
		return "success"
	}
	return fmt.Sprintf("HTTP %d", code)
}
