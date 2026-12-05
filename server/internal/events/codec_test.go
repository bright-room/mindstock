package events

import (
	"testing"

	"github.com/google/uuid"

	"github.com/bright-room/mindstock/server/internal/app"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
)

func TestCodec_RoundTrip(t *testing.T) {
	h := dhousehold.ID(uuid.New())
	p := dproduct.ID(uuid.New())
	r := dresident.ID(uuid.New())
	cases := []app.Event{
		app.StockChanged{Household: h, Product: p},
		app.ProductChanged{Household: h, Product: p},
		app.HouseholdChanged{Household: h},
		app.MembershipRevoked{Household: h, Resident: r},
	}
	for _, want := range cases {
		b, err := encode(want)
		if err != nil {
			t.Fatalf("encode(%#v): %v", want, err)
		}
		got, err := decode(b)
		if err != nil {
			t.Fatalf("decode(%s): %v", b, err)
		}
		if got != want {
			t.Errorf("往復で変わった: got %#v, want %#v", got, want)
		}
	}
}

func TestDecode_UnknownType(t *testing.T) {
	b := []byte(`{"type":"foo.bar","household":"` + uuid.NewString() + `"}`)
	if _, err := decode(b); err == nil {
		t.Fatal("未知の type でエラーにならない")
	}
}

func TestDecode_Broken(t *testing.T) {
	for _, b := range []string{`{`, `{"type":"household.changed","household":"not-a-uuid"}`, `{"type":"stock.changed","household":"` + uuid.NewString() + `"}`} {
		if _, err := decode([]byte(b)); err == nil {
			t.Errorf("壊れた入力 %q でエラーにならない", b)
		}
	}
}

type unknownEvent struct{}

func (unknownEvent) HouseholdID() dhousehold.ID { return dhousehold.ID{} }

func TestEncode_UnknownEvent(t *testing.T) {
	if _, err := encode(unknownEvent{}); err == nil {
		t.Fatal("未知のイベントでエラーにならない")
	}
}
