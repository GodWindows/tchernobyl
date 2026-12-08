package main

import "testing"

func TestPrintoutComesLateWithTheOldValue(t *testing.T) {
	var s Skala
	s.OnClock(1, 0)
	s.OnRods(1, 14.8)
	if out := s.OnClock(1, 0.1); len(out) != 0 {
		t.Fatalf("impression immédiate : %v", out)
	}
	s.OnRods(1, 8) // l'ORM baisse pendant le calcul
	out := s.OnClock(1, Delay+0.1)
	if len(out) != 1 || out[0].ORM != 14.8 || out[0].Level != "danger" {
		t.Fatalf("attendu une impression de l'ancienne valeur : %+v", out)
	}
	if out[0].Text != "SKALA : ORM = 14,8 barres (relevé de 01:08:00)" {
		t.Fatalf("texte : %q", out[0].Text)
	}
	if out := s.OnClock(1, Period+0.1); len(out) != 0 { // second relevé, ORM = 8
		t.Fatalf("relevé suivant imprimé trop tôt : %v", out)
	}
	if out := s.OnClock(1, Period+Delay+0.1); len(out) != 1 || out[0].ORM != 8 {
		t.Fatalf("second relevé : %+v", out)
	}
}

func TestResetDropsPendingSamples(t *testing.T) {
	var s Skala
	s.OnClock(1, 0)
	s.OnRods(1, 20)
	s.OnClock(1, 1)
	if out := s.OnClock(2, Delay+5); len(out) != 0 {
		t.Fatalf("relevé d'une simulation précédente imprimé : %v", out)
	}
}
