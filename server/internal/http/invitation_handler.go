package httpapi

import (
	"context"
	"fmt"

	"github.com/bright-room/mindstock/server/internal/domain"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

func (h *Handler) ListInvitations(ctx context.Context, req api.ListInvitationsRequestObject) (api.ListInvitationsResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	invs, err := h.households.ListInvitations(ctx, me.ID, dhousehold.ID(req.HouseholdId))
	if err != nil {
		return nil, err
	}
	// nil スライスは JSON で null になるので、必ず長さ 0 の非 nil で作る。
	out := make([]api.Invitation, 0, len(invs))
	for _, inv := range invs {
		out = append(out, toAPIInvitation(inv))
	}
	return api.ListInvitations200JSONResponse{Invitations: out}, nil
}

func (h *Handler) IssueInvitation(ctx context.Context, req api.IssueInvitationRequestObject) (api.IssueInvitationResponseObject, error) {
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
	inv, err := h.households.IssueInvitation(ctx, me.ID, dhousehold.ID(req.HouseholdId), role)
	if err != nil {
		return nil, err
	}
	return api.IssueInvitation201JSONResponse(toAPIInvitation(inv)), nil
}

func (h *Handler) RevokeInvitation(ctx context.Context, req api.RevokeInvitationRequestObject) (api.RevokeInvitationResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	code, err := dhousehold.NewCode(req.Code)
	if err != nil {
		return nil, err
	}
	if err := h.households.RevokeInvitation(ctx, me.ID, dhousehold.ID(req.HouseholdId), code); err != nil {
		return nil, err
	}
	return api.RevokeInvitation204Response{}, nil
}

func (h *Handler) PreviewInvitation(ctx context.Context, req api.PreviewInvitationRequestObject) (api.PreviewInvitationResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	code, err := dhousehold.NewCode(req.Code)
	if err != nil {
		return nil, err
	}
	p, err := h.households.PreviewInvitation(ctx, me.ID, code)
	if err != nil {
		return nil, err
	}
	return api.PreviewInvitation200JSONResponse{
		HouseholdName: p.HouseholdName.String(),
		Role:          api.GrantableRole(p.Role.String()),
	}, nil
}

func (h *Handler) JoinHousehold(ctx context.Context, req api.JoinHouseholdRequestObject) (api.JoinHouseholdResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	code, err := dhousehold.NewCode(req.Code)
	if err != nil {
		return nil, err
	}
	joined, err := h.households.Join(ctx, me, code)
	if err != nil {
		return nil, err
	}
	return api.JoinHousehold200JSONResponse(toAPIHousehold(joined, me.ID)), nil
}

func toAPIInvitation(inv dhousehold.Invitation) api.Invitation {
	return api.Invitation{Code: inv.Code.String(), Role: api.GrantableRole(inv.Role.String())}
}
