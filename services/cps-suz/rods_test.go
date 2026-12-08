package main

import (
	"math"
	"testing"
)

func TestLayoutHas211RodsWithExpectedGroups(t *testing.T) {
	counts := map[string]int{}
	seen := map[[2]int]bool{}
	for _, r := range Layout() {
		counts[r.Group]++
		seen[[2]int{r.X, r.Y}] = true
	}
	want := map[string]int{"RR": 139, "AR": 12, "LAR": 12, "USP": 24, "AZ": 24}
	for g, n := range want {
		if counts[g] != n {
			t.Errorf("%s : %d barres, attendu %d", g, counts[g], n)
		}
	}
	if len(seen) != NRods {
		t.Errorf("positions en double : %d positions distinctes", len(seen))
	}
}

func TestInitialORMIsAbout15(t *testing.T) {
	if orm := NewBank().ORM(); math.Abs(orm-14.8) > 0.2 {
		t.Errorf("ORM initial = %.2f", orm)
	}
}

func TestRegulatorWithdrawsARWhenPowerLow(t *testing.T) {
	b := NewBank()
	b.PowerMW = 180
	before := b.Z[indexOf(b, "AR")]
	b.Step(1)
	if after := b.Z[indexOf(b, "AR")]; after >= before {
		t.Errorf("AR devrait remonter : %.3f -> %.3f", before, after)
	}
}

func TestAZ5InsertsAllButUSPAndLocksCommands(t *testing.T) {
	b := NewBank()
	if err := b.Apply(Command{Op: "az5"}); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 200; i++ {
		b.Step(0.1)
	}
	for i, r := range b.Rods {
		want := RodLen
		if r.Group == "USP" {
			want = 0
		}
		if b.Z[i] != want {
			t.Fatalf("barre %d (%s) à %.2f m, attendu %.1f", r.ID, r.Group, b.Z[i], want)
		}
	}
	if b.Apply(Command{Op: "move_group", Group: "RR", Target: 0}) == nil {
		t.Error("un retrait doit être refusé après AZ-5")
	}
}

func TestRegulatedGroupCannotBeMovedByHand(t *testing.T) {
	b := NewBank()
	if b.Apply(Command{Op: "move_group", Group: "AR", Target: 0}) == nil {
		t.Error("AR est piloté par le régulateur")
	}
	if b.Apply(Command{Op: "move_group", Group: "RR", Target: 9}) == nil {
		t.Error("cible hors course acceptée")
	}
}

func indexOf(b *Bank, group string) int {
	for i, r := range b.Rods {
		if r.Group == group {
			return i
		}
	}
	return -1
}

func TestMoveGroupByBatches(t *testing.T) {
	b := NewBank()
	for k := 0; k < 2; k++ {
		if err := b.Apply(Command{Op: "move_group", Group: "RR", Target: 7, Count: 10}); err != nil {
			t.Fatal(err)
		}
	}
	n := 0
	for i, r := range b.Rods {
		if r.Group == "RR" && b.Target[i] == 7 {
			n++
		}
	}
	if n != 20 {
		t.Errorf("%d barres RR envoyées en bas, attendu 20", n)
	}
}

func TestDescribeNamesTheEvent(t *testing.T) {
	subject, level, text := Describe(Command{Op: "move_group", Group: "RR", Target: 7, Count: 10})
	if subject != "evt.cps-suz.group_moved" || level != "ok" || text != "10 barres RR vers 7,0 m" {
		t.Fatalf("move_group : %s %s %q", subject, level, text)
	}
	if subject, level, _ = Describe(Command{Op: "az5"}); subject != "evt.cps-suz.az5_engaged" || level != "danger" {
		t.Fatalf("az5 : %s %s", subject, level)
	}
}
