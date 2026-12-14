# SDMS Chatbot Question Bank

This bank contains 120 prompt examples for retrieval and future intent evaluation. It is not a promise that every question has a fixed report query: current figures require a supported Oracle query, and an unsupported query must be reported as unavailable. The welcome suggestions in the application remain role-specific; do not show admin-only examples to shop roles. Managers are confined to their assigned shop, and Cashier sales data is confined to the signed-in cashier.

## 1. Sales and revenue (12)

1. How many completed sales were recorded today? *(Central Admin, Shop Manager, Cashier; authorized scope)*
2. What was today's revenue?
3. What was yesterday's revenue?
4. What is revenue this month?
5. How many transactions were completed this month?
6. What is the average transaction value this week?
7. How much discount was recorded today?
8. What is the net sales total after discounts this month?
9. Which date had the highest completed sales in this period? *(Admin/system-wide; manager/shop scoped)*
10. Are sales higher this week than last week? *(Only equal, verified periods)*
11. What are the most recent sales I am authorized to view?
12. How do I find a receipt by its transaction reference?

## 2. Products and performance (10)

13. Which products sold the most units this month?
14. Which products generated the highest recorded sales value?
15. What are the top ten products by units sold?
16. Which products had low recorded sales this period?
17. Which active products had no completed sales in this period?
18. How many units of each product were sold this week?
19. Which categories generated the most sales?
20. Which products are at or below their reorder level?
21. How do I register a product? *(Admin/Manager per API permissions)*
22. How do I edit product details? *(Admin/Manager per API permissions)*

## 3. Customers (10)

23. How many operational customers are registered? *(Central Admin)*
24. How many customers were registered this month? *(Authorized scope)*
25. How do I register a customer? *(Central Admin)*
26. How do I search for a customer in my authorized scope?
27. How can I correct a customer's contact information? *(Authorized management role)*
28. How many active customers have a recorded membership? *(Authorized scope)*
29. Which customers had a completed sale this month? *(Only fields and scope authorized to role)*
30. How can I check a customer's discount eligibility?
31. Can a walk-in customer complete a sale?
32. Which table stores operational customer records?

## 4. Memberships and loyalty (10)

33. How many memberships are currently active in my authorized scope?
34. How is completed membership duration calculated?
35. What rule applies to a member with six completed months? *(Shop context required)*
36. What rule applies to a member with twelve completed months? *(Shop context required)*
37. What rule applies to a member with twenty-four completed months? *(Shop context required)*
38. What rule applies to a member with thirty-six completed months? *(Shop context required)*
39. Why did an eligible customer receive no discount?
40. How do I register a membership? *(Authorized management role)*
41. How do I renew or extend a membership? *(Authorized management role)*
42. How do active dates affect membership eligibility?

## 5. Discounts and savings (12)

43. How much discount was applied this month?
44. Which completed sales received a discount in my authorized scope?
45. Why does this receipt show this discount amount?
46. How does SDMS apply an eligible membership discount?
47. Can a Cashier change the discount percentage?
48. When is manager approval required for a discount?
49. What is the difference between a discount rate and discount amount?
50. How does SDMS calculate the final sale amount?
51. What happens if a discount rule is inactive?
52. How does a manager review discount rules? *(Manager/Admin according to endpoint)*
53. How does a shop-specific rule set relate to the global rule set?
54. Can SDMS combine two discount rules automatically?

## 6. Stock and inventory (10)

55. Which products are running low?
56. Which active products are out of stock?
57. How do I check current stock availability?
58. How do I record newly received stock? *(Authorized management role)*
59. How do I record an approved stock adjustment? *(Authorized management role)*
60. What does an inventory movement record contain?
61. Which products may need replenishment review?
62. How do I review recorded stock history?
63. Why can Oracle reject a sale because stock changed?
64. What happens if inventory tracking is disabled for a product?

## 7. Shops and administration (10)

65. How many shops are active? *(Central Admin)*
66. Which shops are active? *(Central Admin)*
67. How do I add a shop? *(Central Admin)*
68. How do I update shop contact information? *(Central Admin)*
69. How do I deactivate a shop? *(Central Admin)*
70. Why can't an in-use shop be permanently deleted? *(Central Admin)*
71. How do I assign a manager to a shop? *(Central Admin)*
72. How do I create a cashier account? *(Central Admin)*
73. What can Central Admin do that a Shop Manager cannot?
74. How does SDMS enforce shop scope?

## 8. Reports and analytics (10)

75. How do I open the Reports Center?
76. How do I generate a sales report for a date range?
77. How do I filter a report to my shop?
78. How can I compare product performance by units?
79. What does the sales trend chart measure?
80. What does average transaction value mean?
81. How do I export an authorized report?
82. Can Central Admin compare shop performance?
83. What does a low-stock report show?
84. What information is included in discount performance reporting?

## 9. POS and cashier operations (10)

85. How do I start a sale in the POS?
86. How do I find and select a customer?
87. How do I add an item to the basket?
88. How do I change an item quantity?
89. How do I remove an item from the basket?
90. How is the pre-discount subtotal shown?
91. Where can I see an approved membership discount?
92. How do I confirm payment and complete checkout?
93. How do I print a completed receipt?
94. What should I do when checkout reports a connection error?

## 10. Database and system support (10)

95. Is the Oracle-backed API reachable?
96. Which Oracle table stores completed sales?
97. Where are operational customer records stored?
98. Where does SDMS store memberships?
99. Where are discount rules and applications recorded?
100. How are a sale and its detail lines related?
101. What does a database trigger do?
102. What is a stored procedure?
103. What is an Oracle package?
104. What happens if Oracle disconnects during an operation?

## 11. Role-specific guidance (8)

105. What tasks can I perform with my current role? *(All authenticated roles)*
106. Which shop is my account assigned to? *(Own assignment only)*
107. Can I view another shop's customer records? *(Shop roles: no)*
108. Can a Cashier see another Cashier's sale history? *(No)*
109. What should I do when a product price looks wrong? *(Cashier: contact manager; Manager: authorized catalogue process)*
110. Which actions require Central Admin access?
111. Why was my request denied for this shop?
112. How do I report an incorrect transaction without changing its history?

## 12. Commercial interpretation and definitions (8)

113. What is the difference between revenue and profit?
114. When can SDMS report product profitability reliably?
115. What does a best-selling product result tell me?
116. Does low stock mean a purchase order was placed?
117. Does a short-term sales increase prove a lasting trend?
118. Why should I compare equal date ranges?
119. What is the difference between subtotal and final total?
120. What evidence supports a statement about customer activity?

## Current fixed-query coverage

The backend has reviewed fixed intents for active shop count, operational customer count, completed sales today/this month/this week, low stock, active memberships, monthly discount total, top shops, and best-selling products. Other prompts may use the constrained Ollama query path if Ollama is configured. That path intentionally rejects joins, unsupported query shapes, protected columns and missing role/shop predicates. A question in this bank is not a claim that a fixed query exists.
