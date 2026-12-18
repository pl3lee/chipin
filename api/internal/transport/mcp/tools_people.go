package mcp

import (
	"context"
	"fmt"
	"strings"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
)

type ListFriendsResult struct {
	Friends []PersonView `json:"friends"`
}

type AddFriendResult struct {
	Person PersonView `json:"person"`
}

type listFriendsArgs struct{}

type addFriendArgs struct {
	Name  string `json:"name" jsonschema:"The friend's name, for example \"Sam Chen\"."`
	Email string `json:"email,omitempty" jsonschema:"Optional email. An existing person with that email becomes the friend instead of a new placeholder."`
}

func (t *toolset) listFriends(ctx context.Context, c *call, _ listFriendsArgs) (*sdk.CallToolResult, ListFriendsResult, error) {
	friends, err := t.services.People.ListFriends(ctx, peopleservice.ListFriendsInput{UserID: c.actor.ID})
	if err != nil {
		return nil, ListFriendsResult{}, err
	}
	result := ListFriendsResult{Friends: make([]PersonView, 0, len(friends.Friends))}
	for _, friend := range friends.Friends {
		result.Friends = append(result.Friends, newPersonView(friend))
	}
	if len(result.Friends) == 0 {
		return sentence("You have no friends yet: add one with add_friend or create a group."), result, nil
	}
	names := make([]string, 0, len(friends.Friends))
	for _, friend := range friends.Friends {
		names = append(names, friend.NormalizedName())
	}

	return sentence(fmt.Sprintf("%d %s: %s.", len(names), plural(len(names), "friend", "friends"), joinLabels(names))), result, nil
}

func (t *toolset) addFriend(ctx context.Context, c *call, in addFriendArgs) (*sdk.CallToolResult, AddFriendResult, error) {
	input := peopleservice.AddFriendInput{UserID: c.actor.ID, Name: in.Name}
	if email := strings.TrimSpace(in.Email); email != "" {
		input.Email = &email
	}
	added, err := t.services.People.AddFriend(ctx, input)
	if err != nil {
		return nil, AddFriendResult{}, err
	}
	result := AddFriendResult{Person: newPersonView(added.Person)}
	description := added.Person.NormalizedName()
	if email := strings.TrimSpace(added.Person.Email); email != "" {
		description += " (" + email + ")"
	}

	return sentence(fmt.Sprintf("Added %s as a friend.", description)), result, nil
}
