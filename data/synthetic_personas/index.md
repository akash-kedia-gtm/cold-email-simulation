# Synthetic persona chunk index

Index ID: `8276b28b-bdee-456e-bcfb-4b0d0abf9554`  
Schema version: 1.0  
Snapshot time: 2026-12-04T05:39:04.624088+00:00  
Verified coverage: **52 chunks, 26,000 personas, 500 personas per chunk**

[Machine-readable index](index.json)

## IDs and membership

| Identifier | Meaning |
| --- | --- |
| `index_id` | Identifies this catalogue of all chunks. |
| `chunk_id` | The existing `database_plan.database_plan_id`; one plan row identifies one logical chunk. |
| `persona_id` | Identifies an individual persona in Supabase. Its chunk is recorded at `generation_metadata.database_plan_id`. |

The chunks already exist as groups of rows in Supabase. They are retrieved by ID when needed. This index contains observed coverage and counts rather than copies of persona profiles or lists of all persona IDs.

Source: project `oavhpcalbswucntnlbzr`, `public.database_plan` and `public.synthetic_personas`.

## Verified contents

All 52 plan IDs have exactly one index entry. Each chunk's actual persona count, distinct employer ID count, distinct job-title count, country, industry, department and seniority match its database plan. This verifies chunk membership and catalogue coverage; it does not assess the realism of individual personas.

The directory descriptions synthesise each chunk's location, industry, department, seniority and representative job titles. Full observed title lists, cities, company sizes and stages are recorded in `index.json`; their individual presence does not guarantee every combination exists in one persona. Employer IDs and names represent fictional employers.

## Chunk directory

Each entry describes a group of 500 synthetic personas and uses its existing database plan ID as the chunk ID.

### 8f33f760-2ee2-4d9e-9e60-81fdcad93dd5

This chunk represents junior Performance Marketing professionals at advertising agencies in India. It brings together paid search, paid social and marketing analysis roles, including Paid Search Associate, Paid Social Coordinator and Performance Marketing Analyst.

### c08e9234-f49c-4747-823a-9b0519b486d2

This chunk covers heads of Enterprise Applications at automotive manufacturers in India. The roles span business applications and ERP, with titles such as Head of Enterprise Applications, Head of Business Applications and Head of ERP Applications.

### 1955aaa3-ef59-49fa-8cff-4299f522c81f

This chunk represents mid-level Learning and Development professionals at automotive manufacturers in India. It covers learning partnerships, training programmes and technical training, with titles such as Learning Partner, Learning Programme Manager and Technical Training Specialist.

### 0347fdbc-27cb-4ef8-b86f-8d11de1bd47f

This chunk covers People Operations directors at business process outsourcing companies in India. Its mix of employee services, HR shared services and people systems includes Director of People Operations, Director of HR Shared Services and Director of People Systems.

### 6d6fcbb1-eedd-4b59-8c8c-757261d79334

This chunk represents heads of Demand Generation at cybersecurity services companies in India. It spans account-based marketing and pipeline marketing, with titles such as Head of Demand Generation, Head of ABM and Head of Pipeline Marketing.

### 8c9af8e0-1ef9-4a83-88a6-e31acbcee650

This chunk covers VP-level Finance professionals at general insurance companies in India. It brings together finance leadership, finance operations and financial control through titles such as VP of Finance, VP of Finance Operations and VP of Financial Control.

### e027f973-afee-4dd8-8e5e-3155624f8c71

This chunk represents heads of Accounting at hospitals in India. Its roles cover financial accounting, financial control and the general ledger, including Head of Accounting, Head of Financial Control and Head of General Ledger.

### fe13464d-2091-4a00-b9d4-02d6644ce057

This chunk covers heads of Channel Sales at industrial machinery companies in India. It spans dealer development, distributor sales and partner channels, with titles such as Head of Channel Sales, Head of Dealer Development and Head of Distributor Sales.

### 04de5efe-846f-4fd1-8de8-06ca451b2d83

This chunk represents executive-level Human Resources leaders at IT consulting and systems integration companies in India. It groups Chief Human Resources Officer, Chief People Officer and Chief People and Culture Officer personas within the same senior leadership segment.

### f39fd2c3-6f4e-4d25-9b5a-d2dad5ec6621

This chunk covers Identity and Access Management directors at IT consulting and systems integration companies in India. It spans identity governance, privileged access and workforce identity, with titles such as Director of Identity and Access Management, Director of Identity Governance and Director of Privileged Access.

### 2af60df2-c7a8-45fe-88ed-6c943f8ca026

This chunk represents VP-level Talent Acquisition leaders at IT consulting and systems integration companies in India. It covers global recruiting, technical hiring and recruitment operations, including VP of Talent Acquisition, VP of Global Recruiting and VP of Technical Recruiting.

### 23179d35-234e-4073-87d2-d969498bd45a

This chunk covers heads of Growth Marketing at payments and merchant services companies in India. It brings together acquisition, growth experimentation and merchant marketing roles, including Head of Growth Marketing, Head of Merchant Acquisition and Head of Growth Experimentation.

### a3958b04-b405-42b0-a53d-9859a9ff90a4

This chunk represents VP-level Partnerships leaders at payments and merchant services companies in India. The roles span banking relationships, merchant partnerships, platform partnerships and strategic alliances, with titles such as VP of Banking Partnerships, VP of Merchant Partnerships and VP of Strategic Alliances.

### 69eeec74-ed5f-422c-b5b2-56dd60da6f6c

This chunk covers heads of Business Systems at road freight companies in India. It brings together fleet, logistics and transport applications with broader business platforms, including Head of Business Systems, Head of Fleet Applications and Head of Logistics Applications.

### deadb491-4f79-4c66-98b5-d50d7eb81ee8

This chunk represents heads of Financial Planning and Analysis at SaaS companies in India. It spans commercial planning, forecasting and strategic finance, with titles such as Head of Commercial FP&A, Head of Financial Forecasting and Head of Strategic Finance.

### f207dedb-9e56-4e68-97e0-0a61be7f2b0a

This chunk covers head-level GTM leaders at SaaS companies in India. It brings together overall go-to-market leadership, GTM operations and GTM strategy through the titles Head of GTM, Head of GTM Operations and Head of GTM Strategy.

### e5fcca04-07f7-4fe5-a04e-8ee47e189a94

This chunk represents Revenue Operations directors at SaaS companies in India. It covers commercial operations, GTM operations, revenue planning and revenue systems, including Director of Revenue Operations, Director of Commercial Operations and Director of Revenue Systems.

### 168908e0-b31d-4dd1-9377-f623fcec67aa

This chunk covers heads of Talent Acquisition at architecture and engineering services companies in the UK. It spans technical recruitment, talent sourcing and recruitment operations, with titles such as Head of Talent Acquisition, Head of Technical Recruitment and Head of Recruitment Operations.

### f57ac1d2-95e0-4e78-9230-57e9e4c2baec

This chunk represents heads of Internal Audit at asset and wealth management companies in the UK. Its roles span investment, operational, technology and risk-based audit, including Head of Internal Audit, Head of Investment Audit and Head of Technology Audit.

### f6b7bd75-f829-4dc7-ab45-47517980aded

This chunk covers Content Marketing directors at business process outsourcing companies in the UK. It brings together brand content, editorial work, customer stories, SEO and thought leadership, with titles such as Director of Content Marketing, Director of Thought Leadership and Editorial Director.

### 54962b0f-666c-44f0-92fd-ecd97609deae

This chunk represents Compensation and Benefits directors at commercial banks in the UK. It covers compensation, employee benefits and total reward, with titles such as Director of Compensation and Benefits, Director of Total Reward and Director of Benefits.

### 2817f180-ad9f-4cef-8c0c-5fc915e3713d

This chunk covers senior People Analytics professionals at commercial banks in the UK. Its analyst and consulting roles span HR data, workforce analysis and people insights, including Senior People Analyst, Senior HR Data Analyst and Lead People Analytics Consultant.

### ee53d124-340a-4d71-ab64-cf1c46c739d3

This chunk represents heads of IT Operations at commercial construction companies in the UK. It spans infrastructure operations, IT support and site service delivery, with titles such as Head of IT Operations, Head of IT Service Delivery and Head of Site IT Operations.

### d5e06a75-2ffa-46d1-9d48-e2843f5a3204

This chunk covers heads of Accounts Receivable at freight forwarding and customs brokerage companies in the UK. It brings together credit control, cash application, collections and order-to-cash roles, including Head of Accounts Receivable, Head of Credit Control and Head of Cash Application.

### 8c9e7235-1048-40ea-a541-abdb148eb3ef

This chunk represents Information Security directors at hospitals in the UK. It spans cyber defence, security assurance, information risk and security operations, with titles such as Director of Information Security, Director of Cyber Defence and Director of Security Operations.

### f954f8d3-3c01-4b0a-a20e-e216684d31a6

This chunk covers Sales Operations directors at IT consulting and systems integration companies in the UK. It includes sales planning, productivity, systems and insights roles, with titles such as Sales Operations Director, Director of Sales Planning and Director of Sales Systems.

### 21250e04-81a0-4ecd-af0d-98a8f00dc99f

This chunk represents Business Development directors at management consulting companies in the UK. It spans new business, client development, bid development and strategic growth, including Director of Business Development, Director of New Business and Director of Client Development.

### 05294762-314d-4edf-997d-12e7cd5cf600

This chunk covers executive-level Finance leaders at management consulting companies in the UK. It brings together Chief Financial Officer, Group CFO and Group Finance Director personas within a senior finance leadership segment.

### 0e189fb1-eadf-4cc3-961a-c6fbbbe22ee4

This chunk represents heads of Partner Enablement at networking equipment companies in the UK. It covers channel training, partner certification, technical enablement and partner readiness, with titles such as Head of Partner Enablement, Head of Channel Training and Head of Partner Certification.

### b8c6a0af-f699-48c0-b66d-e266f34fb909

This chunk covers Demand Generation directors at SaaS companies in the UK. It spans account-based marketing, integrated campaigns and pipeline marketing, including Director of Demand Generation, Director of ABM and Director of Pipeline Marketing.

### 30a6c8d1-5c20-45e2-bf38-ce07992ac9b3

This chunk represents heads of Lifecycle Marketing at software publishing companies in the UK. Its mix of CRM, lifecycle campaigns and customer marketing automation includes Head of Lifecycle Marketing, Head of CRM Marketing and Head of Customer Marketing Automation.

### 8c49f92e-235b-4828-b8d1-a34a486ef02a

This chunk covers Workplace Technology directors at specialty retailers in the UK. It spans the digital workplace, end-user computing and retail workplace systems, with titles such as Director of Workplace Technology, Director of Digital Workplace and Director of End User Computing.

### e5b6e0eb-1fcf-41c7-83a7-c285de5af1cf

This chunk represents senior Content Marketing professionals at streaming media companies in the UK. It brings together content production, audience editing, editorial strategy and SEO content, including Senior Content Marketing Manager, Senior Audience Editor and Senior SEO Content Strategist.

### 2c84fc76-6e9e-48c2-b38b-eb6175641910

This chunk covers VP-level Enterprise Sales leaders at cloud infrastructure and hosting companies in the USA. It spans enterprise new business, regional sales leadership and strategic accounts, with titles such as VP of Enterprise Sales, VP of Enterprise New Business and VP of Strategic Accounts.

### 18ec35d8-2abe-4238-b8e1-828027cd0341

This chunk represents Network Operations directors at cloud infrastructure and hosting companies in the USA. It includes backbone operations, network assurance, delivery and reliability, with titles such as Director of Network Operations, Director of Backbone Operations and Director of Network Reliability.

### 2867d048-4be6-42a5-be5f-6f2a9f388a17

This chunk covers executive-level Information Technology leaders at commercial banks in the USA. It groups Chief Information Officer, Chief Information and Technology Officer and Group CIO personas within a senior technology leadership segment.

### 125d943f-3e20-4704-8cd8-381b77f348ca

This chunk represents Tax directors at consumer electronics companies in the USA. It spans corporate, international and indirect tax, transfer pricing and tax reporting, including Director of Corporate Tax, Director of International Tax and Director of Transfer Pricing.

### a4df7bda-58a9-46fe-be9b-6b5db240af9c

This chunk covers heads of Sales Enablement at cybersecurity services companies in the USA. It brings together sales coaching, onboarding, training and technical enablement, with titles such as Head of Sales Enablement, Head of Sales Coaching and Head of Technical Sales Enablement.

### 4635eb8b-22ce-41cd-8f16-9cfe2dcaba96

This chunk represents mid-level Lifecycle Marketing professionals at e-commerce retailers in the USA. It covers CRM campaigns, email marketing, customer journeys, loyalty and retention, with titles such as Lifecycle Marketing Manager, Email Marketing Manager and Retention Marketing Manager.

### caee6172-d677-4f00-a0ed-f2d9df371e6b

This chunk covers Treasury directors at e-commerce retailers in the USA. Its roles span cash management, liquidity, treasury operations and treasury risk, including Director of Treasury, Director of Cash Management and Director of Liquidity.

### c3c352b6-33e7-460a-af64-879af6d6795e

This chunk represents heads of Enterprise Architecture at general insurance companies in the USA. It spans business, data, integration, solution and technology architecture, with titles such as Head of Enterprise Architecture, Head of Business Architecture and Head of Integration Architecture.

### 3ce9c9ad-e934-4b24-a61a-c5ac70c6ae02

This chunk covers executive-level Human Resources leaders at hospitals in the USA. It brings together Chief Human Resources Officer, Chief People Officer and Chief People and Culture Officer personas within a senior people leadership segment.

### 5f740643-71c6-4f14-bf6c-e81224478943

This chunk represents entry-level People Operations professionals at hotels and resorts in the USA. It covers onboarding, employee services and HR administration, with titles such as People Operations Assistant, HR Coordinator and Onboarding Assistant.

### e3220e39-60ec-4c47-badd-d8cb22655fa6

This chunk covers Accounts Payable directors at industrial distribution companies in the USA. It spans invoice processing, supplier payments, shared services and procure-to-pay operations, including Director of Accounts Payable, Director of Vendor Payments and Director of Procure to Pay.

### 01b347ca-572d-4ed0-ad46-54ef64d57434

This chunk represents VP-level Growth Marketing leaders at IT consulting and systems integration companies in the USA. It covers acquisition marketing, digital growth and demand programmes, with titles such as VP of Growth Marketing, VP of Acquisition Marketing and VP of Demand and Growth.

### 96b4087f-80ea-4d81-a1fa-b1a24efd9ad2

This chunk covers head-level GTM leaders at SaaS companies in the USA. It brings together overall go-to-market leadership, GTM operations and GTM strategy through the titles Head of GTM, Head of GTM Operations and Head of GTM Strategy.

### 98fb7e96-28de-4069-b5d0-8a41863166cd

This chunk represents Marketing Operations directors at SaaS companies in the USA. It spans marketing automation, analytics, campaign operations, data and technology, with titles such as Director of Marketing Operations, Director of Marketing Automation and Director of Marketing Technology.

### 53543acd-2a34-4a88-9fbc-8df6f9cd8ee5

This chunk covers VP-level Infrastructure Engineering leaders at software publishing companies in the USA. It spans cloud infrastructure, platform infrastructure, production operations and reliability, including VP of Infrastructure Engineering, VP of Cloud Infrastructure and VP of Infrastructure Reliability.

### 7e85cc02-e204-4be1-9c89-a0743b753bcb

This chunk represents Revenue Enablement directors at software publishing companies in the USA. Its mix of commercial readiness and go-to-market enablement includes Director of Revenue Enablement, Director of Commercial Readiness and Director of GTM Enablement.

### ea5fdad4-168c-4774-bd9d-b356f0d20344

This chunk covers heads of Deal Desk at technology distribution companies in the USA. It brings together pricing, commercial terms, deal structuring and approvals, with titles such as Head of Deal Desk, Head of Commercial Approvals and Head of Deal Structuring.

### 13981ff7-d35d-4c39-8b95-232111ba79b3

This chunk represents Billing and Collections directors at telecommunications carriers in the USA. It spans billing operations, credit, collections strategy and revenue recovery, including Director of Billing and Collections, Director of Credit and Collections and Director of Revenue Recovery.

### 3d2d272a-c11a-48bd-9cb4-513d3bbc91c0

This chunk covers heads of Workforce Planning at warehousing and fulfillment companies in the USA. It brings together labour planning, shift scheduling, workforce forecasting and peak staffing, with titles such as Head of Workforce Planning, Head of Shift Planning and Head of Peak Staffing.

## Retrieval and later integration

Python can load `index.json` and send its `chunks` array together with the grouped audience rows and the user-provided selection instructions. A selected chunk ID is resolved against the existing persona metadata. One ID for this catalogue is distinct from the 52 valid chunk IDs.

The current `group_campaign_audience` function returns `company`, `role` (department/function), `seniority`, `location` and `rows`. These are the current group fields even though an earlier diagram shows a Job Title column.

For example, this parameterized query retrieves a stable page of professional attributes for one chunk:

```sql
-- $1 = a validated chunk_id from this index
-- $2 = the last persona_id from the previous page, or NULL for the first page
-- $3 = a bounded page size chosen by the server
select persona_id, country, city_or_region, industry, job_function,
       current_title, seniority, company_name, company_size_band, company_stage
from public.synthetic_personas
where generation_metadata->>'database_plan_id' = $1::uuid::text
  and ($2::uuid is null or persona_id > $2::uuid)
order by persona_id
limit $3;
```

Chunk size is a storage grouping. The number of rows and profile fields sent in one LLM request must fit the selected model's context budget; the full 500 wide profiles can be fetched in smaller pages. Persona selection and LLM calls are the next implementation step once the user's instructions are supplied.

## Refresh

This is a snapshot, not a live database mirror. Refresh both files when plans, membership or indexed attributes change. Retain this `index_id` and each existing `chunk_id`, update `generated_at`, and verify the observed counts and coverage against the current plans again.
