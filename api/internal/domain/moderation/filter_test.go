package moderation

import (
	"testing"

	"github.com/google/go-cmp/cmp"
)

func TestMask(t *testing.T) {
	tests := []struct {
		name   string
		input  string
		want   string
		fields string
	}{
		{"case and punctuation", "SHIT! Fuck, shit.", "****! ****, ****.", "comment"},
		{"real names and products", "Dick Johnson, Scunthorpe, Bass Pro Shops, Assassin's Creed", "Dick Johnson, Scunthorpe, Bass Pro Shops, Assassin's Creed", ""},
		{"Unicode", "José 🌶: SHIT; 加点酱. shít shıт", "José 🌶: ****; 加点酱. shít shıт", "comment"},
		{"masked text", "Already ****.", "Already ****.", ""},
		{"slurs and insults", "Faggot dumbass, retard. Twat whore slut wanker dickhead", "****** *******, ******. **** ***** **** ****** ********", "comment"},
		{"everyday receipt words", "Jerk chicken, garden hoe, pork butt, flange, Naked juice, queer eye", "Jerk chicken, garden hoe, pork butt, flange, Naked juice, queer eye", ""},
		{"word boundaries", "bullshit (fuck) godmotherfucker", "******** (****) godmotherfucker", "comment"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			ctx, changes := Track(t.Context(), nil)
			got := Mask(ctx, Comment, test.input)
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("mask (-want +got):\n%s", diff)
			}
			if diff := cmp.Diff(test.fields, changes.Fields()); diff != "" {
				t.Errorf("fields (-want +got):\n%s", diff)
			}
			if diff := cmp.Diff(got, Mask(ctx, Comment, got)); diff != "" {
				t.Errorf("repeated mask (-want +got):\n%s", diff)
			}
		})
	}
}
