from harness import SECOND_EMAIL, dev

me = dev()
for friend in me.friends():
    if friend["email"] == SECOND_EMAIL:
        me.remove_friend(friend["id"])
