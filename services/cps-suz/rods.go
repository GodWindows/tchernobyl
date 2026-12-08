package main

import (
	"fmt"
	"math"
	"sort"
	"strings"
)

// Système de contrôle et de protection (СУЗ) : 211 barres.
const (
	NRods      = 211
	RodLen     = 7.0 // m, course complète
	DriveSpeed = 0.4 // m/s, servomoteurs (≈ 18 s pour une course complète)
	Deadband   = 0.005
	Gain       = 2.0 // m/s par unité d'écart relatif de puissance
)

// Répartition des groupes : 139 RR manuelles, 12 AR (régulation auto globale),
// 12 LAR (régulation auto locale), 24 USP (raccourcies, par le bas), 24 AZ (urgence).
var groupCounts = []struct {
	name  string
	count int
}{{"AZ", 24}, {"USP", 24}, {"AR", 12}, {"LAR", 12}, {"RR", 139}}

type Rod struct {
	ID    int    `json:"id"`
	Group string `json:"group"`
	X     int    `json:"x"`
	Y     int    `json:"y"`
}

// Layout place les 211 barres sur une grille, les plus proches du centre d'abord,
// et répartit les groupes avec un pas premier pour les disperser dans le cœur.
func Layout() []Rod {
	type pt struct{ x, y int }
	var pts []pt
	for x := -9; x <= 9; x++ {
		for y := -9; y <= 9; y++ {
			pts = append(pts, pt{x, y})
		}
	}
	sort.Slice(pts, func(i, j int) bool {
		ri, rj := pts[i].x*pts[i].x+pts[i].y*pts[i].y, pts[j].x*pts[j].x+pts[j].y*pts[j].y
		if ri != rj {
			return ri < rj
		}
		return math.Atan2(float64(pts[i].y), float64(pts[i].x)) < math.Atan2(float64(pts[j].y), float64(pts[j].x))
	})
	var labels []string
	for _, g := range groupCounts {
		for k := 0; k < g.count; k++ {
			labels = append(labels, g.name)
		}
	}
	rods := make([]Rod, NRods)
	for i := range rods {
		rods[i] = Rod{ID: i + 1, Group: labels[(i*97)%NRods], X: pts[i].x, Y: pts[i].y}
	}
	return rods
}

func isGroup(g string) bool {
	for _, c := range groupCounts {
		if c.name == g {
			return true
		}
	}
	return false
}

type Command struct {
	Op         string  `json:"op"`
	Group      string  `json:"group,omitempty"`
	ID         int     `json:"id,omitempty"`
	Target     float64 `json:"target"`
	Count      int     `json:"count,omitempty"` // move_group : n barres seulement (0 = tout le groupe)
	Mode       string  `json:"mode,omitempty"`
	SetpointMW float64 `json:"setpoint_mw,omitempty"`
}

type Bank struct {
	Rods       []Rod
	Z          []float64
	Target     []float64
	Regulator  string // "AR", "LAR" ou "off"
	SetpointMW float64
	AZ5        bool
	PowerMW    float64
}

// NewBank : état vers 01:08, ORM ≈ 15 (AR à mi-course, LAR à 3 m, 12 RR à 2,8 m).
func NewBank() *Bank {
	b := &Bank{Rods: Layout(), Z: make([]float64, NRods), Target: make([]float64, NRods), Regulator: "AR", SetpointMW: 200}
	rr := 0
	for i, r := range b.Rods {
		switch {
		case r.Group == "AR":
			b.Z[i] = 3.5
		case r.Group == "LAR":
			b.Z[i] = 3.0
		case r.Group == "RR" && rr < 12:
			b.Z[i] = 2.8
			rr++
		}
	}
	copy(b.Target, b.Z)
	return b
}

func rodFraction(z float64) float64 { return (1 - math.Cos(math.Pi*z/RodLen)) / 2 }

// ORM : réserve de réactivité opérationnelle, en barres manuelles équivalentes entièrement insérées.
func (b *Bank) ORM() float64 {
	s := 0.0
	for _, z := range b.Z {
		s += rodFraction(z)
	}
	return s
}

func (b *Bank) Moving() int {
	n := 0
	for i := range b.Z {
		if math.Abs(b.Target[i]-b.Z[i]) > 1e-6 {
			n++
		}
	}
	return n
}

func clamp(v, lo, hi float64) float64 { return math.Max(lo, math.Min(hi, v)) }

func (b *Bank) Step(dt float64) {
	if b.Regulator != "off" && !b.AZ5 && b.PowerMW > 0 {
		e := (b.PowerMW - b.SetpointMW) / b.SetpointMW
		v := 0.0
		if math.Abs(e) > Deadband {
			v = clamp(Gain*e, -DriveSpeed, DriveSpeed)
		}
		for i, r := range b.Rods {
			if r.Group == b.Regulator {
				b.Target[i] = clamp(b.Z[i]+v*dt, 0, RodLen)
			}
		}
	}
	for i := range b.Z {
		b.Z[i] += clamp(b.Target[i]-b.Z[i], -DriveSpeed*dt, DriveSpeed*dt)
	}
}

// Describe donne l'événement émis pour une commande acceptée : sujet, niveau, texte du journal.
func Describe(c Command) (subject, level, text string) {
	m := func(v float64) string { return strings.Replace(fmt.Sprintf("%.1f m", v), ".", ",", 1) }
	switch c.Op {
	case "move_group":
		who := "Groupe " + c.Group
		if c.Count > 0 {
			who = fmt.Sprintf("%d barres %s", c.Count, c.Group)
		}
		return "evt.cps-suz.group_moved", "ok", who + " vers " + m(c.Target)
	case "move_rod":
		return "evt.cps-suz.rod_moved", "ok", fmt.Sprintf("Barre %d vers %s", c.ID, m(c.Target))
	case "stop":
		return "evt.cps-suz.rods_stopped", "ok", "Arrêt des barres"
	case "regulator":
		text := "Régulateur : " + map[string]string{"AR": "AR (global)", "LAR": "LAR (local)", "off": "coupé"}[c.Mode]
		if c.SetpointMW != 0 {
			text += fmt.Sprintf(", consigne %.0f MW", c.SetpointMW)
		}
		return "evt.cps-suz.regulator_changed", "ok", text
	case "az5":
		return "evt.cps-suz.az5_engaged", "danger", "AZ-5 appuyé : toutes les barres descendent"
	}
	return "evt.cps-suz.unknown", "info", c.Op
}

func (b *Bank) Apply(c Command) error {
	if b.AZ5 {
		return fmt.Errorf("AZ-5 engagé : les barres descendent, aucune autre commande")
	}
	switch c.Op {
	case "move_group":
		if !isGroup(c.Group) {
			return fmt.Errorf("groupe inconnu : %q", c.Group)
		}
		if c.Group == b.Regulator {
			return fmt.Errorf("le groupe %s est piloté par le régulateur, coupez-le d'abord", c.Group)
		}
		if c.Target < 0 || c.Target > RodLen {
			return fmt.Errorf("cible hors course (0 à %.0f m)", RodLen)
		}
		// Avec Count, on ne prend que des barres pas encore envoyées vers cette cible :
		// enfoncer par paquets limite l'effet de pointe des déplaceurs en graphite.
		moved := 0
		for i, r := range b.Rods {
			if r.Group != c.Group || (c.Count > 0 && (moved == c.Count || b.Target[i] == c.Target)) {
				continue
			}
			b.Target[i] = c.Target
			moved++
		}
	case "move_rod":
		if c.ID < 1 || c.ID > NRods {
			return fmt.Errorf("barre inconnue : %d", c.ID)
		}
		if b.Rods[c.ID-1].Group == b.Regulator {
			return fmt.Errorf("la barre %d est pilotée par le régulateur", c.ID)
		}
		if c.Target < 0 || c.Target > RodLen {
			return fmt.Errorf("cible hors course (0 à %.0f m)", RodLen)
		}
		b.Target[c.ID-1] = c.Target
	case "stop":
		for i, r := range b.Rods {
			if r.Group != b.Regulator {
				b.Target[i] = b.Z[i]
			}
		}
	case "regulator":
		if c.Mode != "AR" && c.Mode != "LAR" && c.Mode != "off" {
			return fmt.Errorf("mode attendu : AR, LAR ou off")
		}
		if c.SetpointMW != 0 {
			if c.SetpointMW < 10 || c.SetpointMW > 3200 {
				return fmt.Errorf("consigne hors plage (10 à 3200 MW)")
			}
			b.SetpointMW = c.SetpointMW
		}
		if b.Regulator != "off" { // le groupe libéré s'arrête là où il est
			for i, r := range b.Rods {
				if r.Group == b.Regulator {
					b.Target[i] = b.Z[i]
				}
			}
		}
		b.Regulator = c.Mode
	case "az5":
		// Toutes les barres descendent, sauf les USP qui entrent par le bas.
		b.AZ5, b.Regulator = true, "off"
		for i, r := range b.Rods {
			if r.Group != "USP" {
				b.Target[i] = RodLen
			}
		}
	default:
		return fmt.Errorf("opération inconnue : %q", c.Op)
	}
	return nil
}
