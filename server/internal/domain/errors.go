// Package domain は全コンテキストで共有するドメインエラーを定義する。
package domain

import "errors"

var (
	ErrNotFound   = errors.New("not found")
	ErrValidation = errors.New("validation failed")
	ErrConflict   = errors.New("conflict")
	ErrForbidden  = errors.New("forbidden")
	// ErrUnauthenticated は資格情報(トークン)が欠落・不正で認証できないことを表す。
	ErrUnauthenticated = errors.New("unauthenticated")
	// ErrTooManyAttempts は試行回数が上限に達したことを表す(招待コードの総当たり対策)。
	ErrTooManyAttempts = errors.New("too many attempts")
)
