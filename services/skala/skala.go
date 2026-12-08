package main

import (
	"fmt"
	"strings"
)

// SKALA, le calculateur de la tranche : l'ORM n'était pas affiché en continu, il était
// calculé par cycles et imprimé avec retard. Les opérateurs pilotaient donc sur une
// valeur périmée. Ici : un relevé toutes les Period secondes, imprimé Delay secondes après.
const (
	Period      = 120.0 // s simulées entre deux relevés
	Delay       = 60.0  // s simulées entre le relevé et l'impression
	StartSecond = 1*3600 + 8*60
)

type Printout struct {
	Epoch     int     `json:"epoch"`
	T         float64 `json:"t"`          // instant de l'impression
	MeasuredT float64 `json:"measured_t"` // instant du relevé
	ORM       float64 `json:"orm"`
	Level     string  `json:"level"`
	Text      string  `json:"text"`
}

type sample struct{ t, orm float64 }

type Skala struct {
	epoch   int
	orm     float64 // dernière ORM reçue de cps-suz pour cette simulation
	haveORM bool
	next    float64 // instant du prochain relevé
	pending []sample
}

// OnRods enregistre l'ORM courante publiée par cps-suz.
func (s *Skala) OnRods(epoch int, orm float64) {
	if epoch == s.epoch {
		s.orm, s.haveORM = orm, true
	}
}

// OnClock avance au temps t et rend les impressions qui tombent maintenant.
func (s *Skala) OnClock(epoch int, t float64) []Printout {
	if epoch != s.epoch { // nouvelle simulation : relevés perdus
		*s = Skala{epoch: epoch}
	}
	if s.haveORM && t >= s.next {
		s.pending = append(s.pending, sample{t, s.orm})
		s.next = t + Period
	}
	var out []Printout
	for len(s.pending) > 0 && s.pending[0].t+Delay <= t {
		p := s.pending[0]
		s.pending = s.pending[1:]
		out = append(out, printout(epoch, t, p))
	}
	return out
}

func printout(epoch int, t float64, p sample) Printout {
	level := "info"
	switch {
	case p.orm < 15:
		level = "danger"
	case p.orm < 26:
		level = "warn"
	}
	orm := strings.Replace(fmt.Sprintf("%.1f", p.orm), ".", ",", 1)
	text := fmt.Sprintf("SKALA : ORM = %s barres (relevé de %s)", orm, clock(p.t))
	return Printout{Epoch: epoch, T: t, MeasuredT: p.t, ORM: p.orm, Level: level, Text: text}
}

func clock(t float64) string {
	s := int(t) + StartSecond
	return fmt.Sprintf("%02d:%02d:%02d", s/3600%24, s/60%60, s%60)
}
