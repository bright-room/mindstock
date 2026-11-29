package stock

import "testing"

func TestJudgeNeed(t *testing.T) {
	tests := []struct {
		name   string
		status Status
		wanted Wanted
		want   Need
	}{
		{"切らし・希望なし", StatusOut, NotWanted, NeedShortage},
		{"切らし・希望あり", StatusOut, WantedOf(true), NeedShortage},
		{"残りわずか・希望あり", StatusLow, WantedOf(true), NeedShortage},
		{"十分・希望あり", StatusOK, WantedOf(true), NeedWanted},
		{"十分・希望なし", StatusOK, NotWanted, NeedNone},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := JudgeNeed(tt.status, tt.wanted); got != tt.want {
				t.Errorf("JudgeNeed(%s, %v) = %s, want %s", tt.status, tt.wanted.IsWanted(), got, tt.want)
			}
		})
	}
}

func TestNeedOnList(t *testing.T) {
	if !NeedShortage.OnList() || !NeedWanted.OnList() {
		t.Error("shortage / wanted must be on list")
	}
	if NeedNone.OnList() {
		t.Error("none must not be on list")
	}
	if !NeedShortage.IsShortage() || !NeedWanted.IsWanted() || !NeedNone.IsNone() {
		t.Error("predicates")
	}
	if !WantedOf(true).IsWanted() || WantedOf(false).IsWanted() || NotWanted.IsWanted() {
		t.Error("Wanted predicate")
	}
}
