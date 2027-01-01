// Command bench load-tests the Live Q&A app with isucandar and checks correctness.
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/isucon/isucandar"
	"github.com/isucon/isucandar/score"
)

func main() {
	target := flag.String("target", "http://localhost:3000", "app URL")
	token := flag.String("host-token", os.Getenv("HOST_TOKEN"), "host token (used to initialize data)")
	name := flag.String("scenario", "mixed", "browse | hotvote | reconnect | mixed")
	duration := flag.Duration("duration", 30*time.Second, "load duration")
	seed := flag.Uint64("seed", 1, "input seed; the same seed sends the same questions and voters")
	flag.Parse()

	load, found := loads[*name]
	if !found || *token == "" {
		flag.Usage()
		os.Exit(2)
	}
	fmt.Printf("scenario=%s duration=%s seed=%d target=%s\n", *name, *duration, *seed, *target)

	s := newScenario(strings.TrimRight(*target, "/"), *token, load, *seed)
	b, err := isucandar.NewBenchmark(
		isucandar.WithPrepareTimeout(60*time.Second),
		isucandar.WithLoadTimeout(*duration),
	)
	if err != nil {
		panic(err)
	}
	b.AddScenario(s)
	os.Exit(report(s, b.Start(context.Background())))
}

func report(s *Scenario, result *isucandar.BenchmarkResult) int {
	total := result.Score.Total()
	breakdown := result.Score.Breakdown()
	counts := result.Errors.Count()

	fmt.Printf("\n%-10s %8s %7s %7s %9s %9s\n", "operation", "ok", "late", "errors", "p50", "p99")
	for _, tag := range []score.ScoreTag{tagPost, tagVote, tagBrowse, tagReconnect} {
		late := "-"
		if tag == tagPost || tag == tagVote {
			late = fmt.Sprint(s.lateCount(tag))
		}
		ls := s.latencies(tag)
		fmt.Printf("%-10s %8d %7s %7d %9s %9s\n", tag, breakdown[tag], late, counts[string(tag)], pct(ls, 50), pct(ls, 99))
	}
	for i, err := range result.Errors.All() {
		if i == 5 {
			break
		}
		fmt.Println("  error:", err)
	}

	switch {
	case counts[string(isucandar.ErrPrepare)] > 0:
		return fail("initialize or consistency check failed")
	case counts[string(ErrCritical)] > 0:
		return fail("%d data errors (wrong vote counts, missing questions or wrong order)", counts[string(ErrCritical)])
	}
	fmt.Printf("\nPASS score=%d (post %d×%d + vote %d×%d - errors %d)\n",
		max(total, 0), breakdown[tagPost], weights[tagPost], breakdown[tagVote], weights[tagVote], breakdown[tagError])
	return 0
}

func pct(ls []time.Duration, p int) string {
	if len(ls) == 0 {
		return "-"
	}
	slices.Sort(ls)
	return ls[(len(ls)-1)*p/100].Round(100 * time.Microsecond).String()
}

func fail(format string, args ...any) int {
	fmt.Printf("\nFAIL "+format+"\n", args...)
	return 1
}
