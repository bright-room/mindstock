package stock

// Wanted は利用者が手動で「買い物リストに入れたい」と示した希望。
type Wanted struct {
	v bool
}

// NotWanted は希望していない状態。
var NotWanted = Wanted{}

// WantedOf は希望の有無から Wanted を作る。
func WantedOf(b bool) Wanted { return Wanted{v: b} }

func (w Wanted) IsWanted() bool { return w.v }

// Need は買い物リストに載せる理由の区分。
type Need string

const (
	NeedShortage Need = "shortage"
	NeedWanted   Need = "wanted"
	NeedNone     Need = "none"
)

func (n Need) String() string { return string(n) }

func (n Need) IsShortage() bool { return n == NeedShortage }
func (n Need) IsWanted() bool   { return n == NeedWanted }
func (n Need) IsNone() bool     { return n == NeedNone }

// OnList は買い物リストに載るかどうか。
func (n Need) OnList() bool { return !n.IsNone() }

// JudgeNeed は在庫の状態と手動希望から買い物の要否を判定する。
// 状態が ok 以外なら shortage、ok かつ希望ありなら wanted、それ以外は none。
func JudgeNeed(s Status, w Wanted) Need {
	switch {
	case !s.IsOK():
		return NeedShortage
	case w.IsWanted():
		return NeedWanted
	}
	return NeedNone
}
