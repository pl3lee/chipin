from harness import Share, invite_token, second_person, write_env

mia = second_person()
cabin = mia.create_group("Ski cabin", "trip", ["Casey"])
casey = next(member for member in cabin["members"] if member["name"] == "Casey")
mia.add_expense(
    cabin["id"],
    "Lift tickets",
    [Share(mia.user_id, 10000, 5000), Share(casey["id"], 0, 5000)],
)
club = mia.create_group("Book club", "other", [])
write_env({"INVITE_TOKEN": invite_token(cabin), "PASTE_TOKEN": invite_token(club)})
