package resident

import (
	"errors"
	"strings"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain"
)

func TestNewDisplayName_Trims(t *testing.T) {
	tests := []struct {
		name string
		raw  string
		want string
	}{
		{name: "半角空白", raw: "  たろう  ", want: "たろう"},
		{name: "全角空白 U+3000", raw: "　たろう　", want: "たろう"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := NewDisplayName(tt.raw)
			if err != nil {
				t.Fatalf("NewDisplayName(%q) returned error: %v", tt.raw, err)
			}
			if got.String() != tt.want {
				t.Errorf("String() = %q, want %q", got.String(), tt.want)
			}
		})
	}
}

func TestNewDisplayName_Length(t *testing.T) {
	t.Run("空と空白のみは ErrValidation", func(t *testing.T) {
		for _, raw := range []string{"", "   ", "　　"} {
			_, err := NewDisplayName(raw)
			if !errors.Is(err, domain.ErrValidation) {
				t.Errorf("NewDisplayName(%q) error = %v, want ErrValidation", raw, err)
			}
		}
	})
	t.Run("100 文字は OK", func(t *testing.T) {
		if _, err := NewDisplayName(strings.Repeat("あ", 100)); err != nil {
			t.Errorf("100 runes returned error: %v", err)
		}
	})
	t.Run("101 文字は ErrValidation", func(t *testing.T) {
		_, err := NewDisplayName(strings.Repeat("あ", 101))
		if !errors.Is(err, domain.ErrValidation) {
			t.Errorf("101 runes error = %v, want ErrValidation", err)
		}
	})
	t.Run("前後空白を除いてから数える", func(t *testing.T) {
		if _, err := NewDisplayName("　" + strings.Repeat("あ", 100) + "　"); err != nil {
			t.Errorf("100 runes with full-width padding returned error: %v", err)
		}
	})
}

func TestNewAuthSubject_Blank(t *testing.T) {
	_, err := NewAuthSubject(" ")
	if !errors.Is(err, domain.ErrValidation) {
		t.Errorf("NewAuthSubject(\" \") error = %v, want ErrValidation", err)
	}
}

func TestParseID_Invalid(t *testing.T) {
	_, err := ParseID("not-a-uuid")
	if !errors.Is(err, domain.ErrValidation) {
		t.Errorf("ParseID(invalid) error = %v, want ErrValidation", err)
	}
}

func TestRegister_AssignsID(t *testing.T) {
	subject, err := NewAuthSubject("subject-1")
	if err != nil {
		t.Fatalf("NewAuthSubject: %v", err)
	}
	name, err := NewDisplayName("たろう")
	if err != nil {
		t.Fatalf("NewDisplayName: %v", err)
	}
	a := Register(subject, name)
	b := Register(subject, name)
	if a.ID == b.ID {
		t.Errorf("Register produced the same ID twice: %s", a.ID)
	}
}

func TestRename(t *testing.T) {
	subject, err := NewAuthSubject("subject-1")
	if err != nil {
		t.Fatalf("NewAuthSubject: %v", err)
	}
	name, err := NewDisplayName("たろう")
	if err != nil {
		t.Fatalf("NewDisplayName: %v", err)
	}
	newName, err := NewDisplayName("はなこ")
	if err != nil {
		t.Fatalf("NewDisplayName: %v", err)
	}
	before := Register(subject, name)
	after := before.Rename(newName)
	if after.DisplayName.String() != "はなこ" {
		t.Errorf("DisplayName = %q, want %q", after.DisplayName.String(), "はなこ")
	}
	if after.ID != before.ID {
		t.Errorf("ID changed: %s -> %s", before.ID, after.ID)
	}
}
