package httpapi

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/bright-room/mindstock/server/internal/domain"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

func (h *Handler) ListHouseholds(ctx context.Context, _ api.ListHouseholdsRequestObject) (api.ListHouseholdsResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	hs, err := h.households.List(ctx, me.ID)
	if err != nil {
		return nil, err
	}
	// nil スライスは JSON で null になるので、必ず長さ 0 の非 nil で作る。
	out := make([]api.Household, 0, len(hs))
	for _, hh := range hs {
		out = append(out, toAPIHousehold(hh, me.ID))
	}
	return api.ListHouseholds200JSONResponse{Households: out}, nil
}

func (h *Handler) CreateHousehold(ctx context.Context, req api.CreateHouseholdRequestObject) (api.CreateHouseholdResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	if req.Body == nil {
		return nil, fmt.Errorf("%w: request body is required", domain.ErrValidation)
	}
	name, err := dhousehold.NewName(req.Body.Name)
	if err != nil {
		return nil, err
	}
	created, err := h.households.Create(ctx, me, name)
	if err != nil {
		return nil, err
	}
	return api.CreateHousehold201JSONResponse(toAPIHousehold(created, me.ID)), nil
}

func (h *Handler) RenameHousehold(ctx context.Context, req api.RenameHouseholdRequestObject) (api.RenameHouseholdResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	if req.Body == nil {
		return nil, fmt.Errorf("%w: request body is required", domain.ErrValidation)
	}
	name, err := dhousehold.NewName(req.Body.Name)
	if err != nil {
		return nil, err
	}
	renamed, err := h.households.Rename(ctx, me.ID, dhousehold.ID(req.HouseholdId), name)
	if err != nil {
		return nil, err
	}
	return api.RenameHousehold200JSONResponse(toAPIHousehold(renamed, me.ID)), nil
}

func (h *Handler) LeaveHousehold(ctx context.Context, req api.LeaveHouseholdRequestObject) (api.LeaveHouseholdResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.households.Leave(ctx, me.ID, dhousehold.ID(req.HouseholdId)); err != nil {
		return nil, err
	}
	return api.LeaveHousehold204Response{}, nil
}

func (h *Handler) ChangeMemberRole(ctx context.Context, req api.ChangeMemberRoleRequestObject) (api.ChangeMemberRoleResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	if req.Body == nil {
		return nil, fmt.Errorf("%w: request body is required", domain.ErrValidation)
	}
	role, err := dhousehold.ParseGrantableRole(string(req.Body.Role))
	if err != nil {
		return nil, err
	}
	updated, err := h.households.ChangeRole(ctx, me.ID, dhousehold.ID(req.HouseholdId), dresident.ID(req.ResidentId), role)
	if err != nil {
		return nil, err
	}
	return api.ChangeMemberRole200JSONResponse(toAPIHousehold(updated, me.ID)), nil
}

func (h *Handler) RemoveMember(ctx context.Context, req api.RemoveMemberRequestObject) (api.RemoveMemberResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	hid, target := dhousehold.ID(req.HouseholdId), dresident.ID(req.ResidentId)
	remove := h.households.RemoveMember
	if req.Params.RevokeInvitations != nil && *req.Params.RevokeInvitations {
		remove = h.households.RemoveMemberAndRevokeInvitations
	}
	if _, err := remove(ctx, me.ID, hid, target); err != nil {
		return nil, err
	}
	return api.RemoveMember204Response{}, nil
}

// toAPIHousehold は世帯を API 型に変換する。myRole は viewer 自身の役割。
// 呼び出し時点で viewer は世帯のメンバーである(サービスが保証する)。
func toAPIHousehold(h dhousehold.Household, viewer dresident.ID) api.Household {
	members := make([]api.Member, 0, len(h.Members))
	var myRole dhousehold.Role
	for _, m := range h.Members {
		members = append(members, api.Member{
			ResidentId:  uuid.UUID(m.Resident.ID),
			DisplayName: m.Resident.DisplayName.String(),
			Role:        api.Role(m.Role.String()),
		})
		if m.Resident.ID == viewer {
			myRole = m.Role
		}
	}
	return api.Household{
		Id:      uuid.UUID(h.ID),
		Name:    h.Name.String(),
		MyRole:  api.Role(myRole.String()),
		Members: members,
	}
}
