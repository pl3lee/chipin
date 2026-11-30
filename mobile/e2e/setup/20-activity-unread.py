from harness import Share, dev, second_person

COMMENTS = 51

me = dev()
mia = second_person()
maple = me.group("Maple Street")
me.add_member(maple["id"], mia.user_id)
expense = mia.add_expense(
    maple["id"],
    "Moving van",
    [Share(mia.user_id, 2500, 2500), Share(me.user_id, 1500, 1500)],
)
for number in range(1, COMMENTS + 1):
    mia.comment(expense["id"], f"Trip {number}")
