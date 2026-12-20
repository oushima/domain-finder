package suggest

import (
	"testing"

	"github.com/oushima/solaris-domain-name-search/backend/internal/patterns"
)

func TestGenerateCandidatesRespectsSingleWordAndRules(t *testing.T) {
	rules := patterns.Rules{
		Contains:       []string{"r"},
		SingleWordOnly: true,
		MinLength:      4,
		MaxLength:      7,
	}
	cands := GenerateCandidates("solaris", "solar", rules, 20)
	if len(cands) == 0 {
		t.Fatalf("expected candidates to be generated")
	}
	for _, c := range cands {
		if !c.IsSingleWord {
			t.Errorf("expected single word only, got %+v", c)
		}
		if !patterns.Matches(c.Stem, rules, c.IsSingleWord) {
			t.Errorf("candidate %q failed pattern match", c.Stem)
		}
	}
}

func TestGeneratePatternOnlyWithoutQuery(t *testing.T) {
	rules := patterns.Rules{
		StartsWith: "s",
		Contains:   []string{"o"},
		Positions:  []patterns.PositionRule{{Index: 1, Value: "s"}},
	}
	cands := GenerateCandidates("", "", rules, 10)
	if len(cands) == 0 {
		t.Fatalf("expected pattern-only candidates even with empty query")
	}
}

func TestScoreRanking(t *testing.T) {
	good := Candidate{Stem: "solis", IsSingleWord: true, IsExact: true, Relation: "exact"}
	weak := Candidate{Stem: "get-solis-super-long-name", IsSingleWord: false, Relation: "hack"}
	s1, _ := Score(good, "com", "solis")
	s2, _ := Score(weak, "xyz", "solis")
	if s1 <= s2 {
		t.Fatalf("expected short single-word .com (%d) to outrank long compound .xyz (%d)", s1, s2)
	}
}
