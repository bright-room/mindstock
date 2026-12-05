// Package app はユースケース層の共通部品(イベント・Publisher・TxRunner)を提供する。
package app

import (
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
)

// Event は世帯に紐づくリアルタイム通知用のイベント。
type Event interface {
	HouseholdID() dhousehold.ID
}

// StockChanged は在庫が変わったこと。
type StockChanged struct {
	Household dhousehold.ID
	Product   dproduct.ID
}

func (e StockChanged) HouseholdID() dhousehold.ID { return e.Household }

// ProductChanged は商品(マスタ)が変わったこと。
type ProductChanged struct {
	Household dhousehold.ID
	Product   dproduct.ID
}

func (e ProductChanged) HouseholdID() dhousehold.ID { return e.Household }

// HouseholdChanged は世帯の情報やメンバー構成が変わったこと。
type HouseholdChanged struct {
	Household dhousehold.ID
}

func (e HouseholdChanged) HouseholdID() dhousehold.ID { return e.Household }

// MembershipRevoked は居住者が世帯から外れたこと。該当居住者の購読は閉じられる。
type MembershipRevoked struct {
	Household dhousehold.ID
	Resident  dresident.ID
}

func (e MembershipRevoked) HouseholdID() dhousehold.ID { return e.Household }

// Publisher はイベントを発行する。実装は呼び出し元をブロックしてはならない。
type Publisher interface {
	Publish(e Event)
}
