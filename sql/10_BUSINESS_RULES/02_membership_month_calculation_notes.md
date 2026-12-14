# Membership month and discount rules

Membership duration uses calendar months with month-end clamping. The global default is 0% at 0-5 completed months, then 1%, 2%, 3%, and 4% at 6, 12, 24, and 36 completed months. A complete shop-specific override takes precedence; legacy rules are not silently applied. `01_verify_membership_rule_policy.sql` compares active global rows to the approved policy without changing data.
