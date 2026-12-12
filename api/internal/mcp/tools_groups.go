package mcp

import (
	"context"
	"fmt"
	"strings"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
)

type WhoAmIResult struct {
	Person          PersonView `json:"person"`
	DefaultCurrency string     `json:"default_currency"`
}

type ListGroupsResult struct {
	Groups []GroupView `json:"groups"`
}

type GetGroupResult struct {
	Group GroupView `json:"group"`
}

type MemberArg struct {
	Person string `json:"person,omitempty" jsonschema:"An existing person: an id, an exact name, an email, or me. Use name instead to create a placeholder."`
	Name   string `json:"name,omitempty" jsonschema:"The name of a new placeholder who has not signed in yet."`
	Email  string `json:"email,omitempty" jsonschema:"Optional email of the new placeholder; signing in with Google under it claims the placeholder later."`
}

type whoAmIArgs struct{}

type listGroupsArgs struct {
	IncludeArchived bool `json:"include_archived,omitempty" jsonschema:"Include archived groups. Defaults to false."`
}

type getGroupArgs struct {
	Group string `json:"group" jsonschema:"The group id or exact name, for example \"Lisbon trip\"."`
}

type createGroupArgs struct {
	Name            string      `json:"name" jsonschema:"The group name, 1 to 80 characters, for example \"Lisbon trip\"."`
	Kind            string      `json:"kind,omitempty" jsonschema:"home, trip, couple or other. Defaults to other."`
	DefaultCurrency string      `json:"default_currency,omitempty" jsonschema:"ISO 4217 code such as EUR. Defaults to your own default currency."`
	Members         []MemberArg `json:"members,omitempty" jsonschema:"People to add besides you. You are always a member."`
}

type AddGroupMemberResult struct {
	Group  GroupRefView    `json:"group"`
	Member GroupMemberView `json:"member"`
}

type addGroupMemberArgs struct {
	Group  string `json:"group" jsonschema:"The group id or exact name, for example \"Lisbon trip\"."`
	Person string `json:"person,omitempty" jsonschema:"An existing person: an id, an exact name, an email, or me."`
	Name   string `json:"name,omitempty" jsonschema:"The name of a new placeholder who has not signed in yet."`
	Email  string `json:"email,omitempty" jsonschema:"Optional email of the new placeholder."`
}

func (t *toolset) whoami(_ context.Context, c *call, _ whoAmIArgs) (*sdk.CallToolResult, WhoAmIResult, error) {
	result := WhoAmIResult{
		Person:          newPersonView(c.actor),
		DefaultCurrency: c.actor.NormalizedDefaultCurrency(),
	}
	description := c.actor.NormalizedEmail()
	if description == "" {
		description = "no email yet"
	}

	return sentence(fmt.Sprintf("You are %s <%s>, default currency %s.", c.actor.NormalizedName(), description, result.DefaultCurrency)), result, nil
}

func (t *toolset) listGroups(ctx context.Context, c *call, in listGroupsArgs) (*sdk.CallToolResult, ListGroupsResult, error) {
	groups, err := t.services.Groups.ListGroups(ctx, groupservice.ListGroupsInput{
		UserID:          c.actor.ID,
		IncludeArchived: in.IncludeArchived,
	})
	if err != nil {
		return nil, ListGroupsResult{}, err
	}
	result := ListGroupsResult{Groups: make([]GroupView, 0, len(groups.Groups))}
	for _, group := range groups.Groups {
		result.Groups = append(result.Groups, newGroupView(group))
	}
	if len(result.Groups) == 0 {
		return sentence("You are not a member of any group."), result, nil
	}
	phrases := make([]string, 0, len(result.Groups))
	for _, group := range groups.Groups {
		phrases = append(phrases, groupPhraseOf(group))
	}

	return sentence(fmt.Sprintf("%d %s: %s.", len(phrases), plural(len(phrases), "group", "groups"), strings.Join(phrases, ", "))), result, nil
}

func (t *toolset) getGroup(ctx context.Context, c *call, in getGroupArgs) (*sdk.CallToolResult, GetGroupResult, error) {
	group, err := c.resolver.group(ctx, in.Group)
	if err != nil {
		return nil, GetGroupResult{}, err
	}
	result := GetGroupResult{Group: newGroupView(group)}
	members := make([]string, 0, len(group.Members))
	for _, member := range group.Members {
		members = append(members, personLabel(member.User, c.actor.ID))
	}

	return sentence(fmt.Sprintf("%s: %s.", groupPhraseOf(group), joinLabels(members))), result, nil
}

func (t *toolset) createGroup(ctx context.Context, c *call, in createGroupArgs) (*sdk.CallToolResult, GetGroupResult, error) {
	members := make([]groupservice.MemberSpec, 0, len(in.Members))
	for _, member := range in.Members {
		spec, err := c.memberSpec(ctx, member)
		if err != nil {
			return nil, GetGroupResult{}, err
		}
		members = append(members, spec)
	}
	created, err := t.services.Groups.CreateGroup(ctx, groupservice.CreateGroupInput{
		User:            c.actor,
		Name:            in.Name,
		Kind:            in.Kind,
		DefaultCurrency: in.DefaultCurrency,
		Members:         members,
		ViaAgent:        true,
	})
	if err != nil {
		return nil, GetGroupResult{}, err
	}
	result := GetGroupResult{Group: newGroupView(created.Group)}

	return sentence(fmt.Sprintf("Created %s.", groupPhraseOf(created.Group))), result, nil
}

func (t *toolset) addGroupMember(ctx context.Context, c *call, in addGroupMemberArgs) (*sdk.CallToolResult, AddGroupMemberResult, error) {
	group, err := c.resolver.group(ctx, in.Group)
	if err != nil {
		return nil, AddGroupMemberResult{}, err
	}
	spec, err := c.memberSpec(ctx, MemberArg{Person: in.Person, Name: in.Name, Email: in.Email})
	if err != nil {
		return nil, AddGroupMemberResult{}, err
	}
	added, err := t.services.Groups.AddMember(ctx, groupservice.AddMemberInput{
		UserID:   c.actor.ID,
		GroupID:  group.ID,
		PersonID: spec.PersonID,
		Name:     spec.Name,
		Email:    spec.Email,
		ViaAgent: true,
	})
	if err != nil {
		return nil, AddGroupMemberResult{}, err
	}
	result := AddGroupMemberResult{
		Group:  newGroupRefView(group),
		Member: newGroupMemberView(added.Group, added.Member),
	}

	return sentence(fmt.Sprintf("Added %s to %q.", added.Member.User.NormalizedName(), group.Name)), result, nil
}

func (c *call) memberSpec(ctx context.Context, member MemberArg) (groupservice.MemberSpec, error) {
	person := strings.TrimSpace(member.Person)
	name := strings.TrimSpace(member.Name)
	switch {
	case person != "" && name != "":
		return groupservice.MemberSpec{}, badArgErrorf("a member takes either person or name, not both: use person for someone you already know and name for a new placeholder")
	case person != "":
		resolved, err := c.resolver.person(ctx, person)
		if err != nil {
			return groupservice.MemberSpec{}, err
		}

		return groupservice.MemberSpec{PersonID: resolved.ID}, nil
	case name != "":
		return groupservice.MemberSpec{Name: name, Email: strings.TrimSpace(member.Email)}, nil
	case strings.TrimSpace(member.Email) != "":
		return groupservice.MemberSpec{}, badArgErrorf("a member with an email also needs a name")
	default:
		return groupservice.MemberSpec{}, badArgErrorf("each member needs a person reference or a name")
	}
}
