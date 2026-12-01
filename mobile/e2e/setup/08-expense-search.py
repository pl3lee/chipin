from harness import Share, dev

me = dev()
maple = me.group("Maple Street")
me.add_expense(
    maple["id"], "Roast chicken", [Share(me.user_id, 1000, 1000)], days_ago=60
)
