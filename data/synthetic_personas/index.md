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

City names, titles, company sizes and stages below are the exact observed values. These are separate coverage sets: a particular combination still needs to be checked against individual rows. Employer IDs and names represent fictional employers and do not establish correspondence to real companies in an uploaded audience.

## Chunk directory

| Chunk ID | Country | Industry | Department | Seniority | Personas | Companies | Titles |
| --- | --- | --- | --- | --- | ---: | ---: | ---: |
| `8f33f760-2ee2-4d9e-9e60-81fdcad93dd5` | India | Advertising Agencies | Performance Marketing | junior | 500 | 100 | 3 |
| `c08e9234-f49c-4747-823a-9b0519b486d2` | India | Automotive Manufacturing | Enterprise Applications | head | 500 | 175 | 3 |
| `1955aaa3-ef59-49fa-8cff-4299f522c81f` | India | Automotive Manufacturing | Learning and Development | mid | 500 | 225 | 3 |
| `0347fdbc-27cb-4ef8-b86f-8d11de1bd47f` | India | Business Process Outsourcing | People Operations | director | 500 | 325 | 7 |
| `6d6fcbb1-eedd-4b59-8c8c-757261d79334` | India | Cybersecurity Services | Demand Generation | head | 500 | 375 | 4 |
| `8c9af8e0-1ef9-4a83-88a6-e31acbcee650` | India | General Insurance | Finance | VP | 500 | 425 | 3 |
| `e027f973-afee-4dd8-8e5e-3155624f8c71` | India | Hospitals | Accounting | head | 500 | 325 | 4 |
| `fe13464d-2091-4a00-b9d4-02d6644ce057` | India | Industrial Machinery | Channel Sales | head | 500 | 425 | 9 |
| `04de5efe-846f-4fd1-8de8-06ca451b2d83` | India | IT Consulting and Systems Integration | Human Resources | CXO | 500 | 500 | 3 |
| `f39fd2c3-6f4e-4d25-9b5a-d2dad5ec6621` | India | IT Consulting and Systems Integration | Identity and Access Management | director | 500 | 275 | 10 |
| `2af60df2-c7a8-45fe-88ed-6c943f8ca026` | India | IT Consulting and Systems Integration | Talent Acquisition | VP | 500 | 300 | 9 |
| `23179d35-234e-4073-87d2-d969498bd45a` | India | Payments and Merchant Services | Growth Marketing | head | 500 | 200 | 10 |
| `a3958b04-b405-42b0-a53d-9859a9ff90a4` | India | Payments and Merchant Services | Partnerships | VP | 500 | 100 | 8 |
| `69eeec74-ed5f-422c-b5b2-56dd60da6f6c` | India | Road Freight | Business Systems | head | 500 | 375 | 9 |
| `deadb491-4f79-4c66-98b5-d50d7eb81ee8` | India | SaaS | Financial Planning and Analysis | head | 500 | 225 | 5 |
| `f207dedb-9e56-4e68-97e0-0a61be7f2b0a` | India | SaaS | GTM | head | 500 | 500 | 3 |
| `e5fcca04-07f7-4fe5-a04e-8ee47e189a94` | India | SaaS | Revenue Operations | director | 500 | 150 | 5 |
| `168908e0-b31d-4dd1-9377-f623fcec67aa` | UK | Architecture and Engineering Services | Talent Acquisition | head | 500 | 500 | 4 |
| `f57ac1d2-95e0-4e78-9230-57e9e4c2baec` | UK | Asset and Wealth Management | Internal Audit | head | 500 | 250 | 6 |
| `f6b7bd75-f829-4dc7-ab45-47517980aded` | UK | Business Process Outsourcing | Content Marketing | director | 500 | 125 | 9 |
| `54962b0f-666c-44f0-92fd-ecd97609deae` | UK | Commercial Banking | Compensation and Benefits | director | 500 | 400 | 5 |
| `2817f180-ad9f-4cef-8c0c-5fc915e3713d` | UK | Commercial Banking | People Analytics | senior | 500 | 475 | 6 |
| `ee53d124-340a-4d71-ab64-cf1c46c739d3` | UK | Commercial Construction | IT Operations | head | 500 | 100 | 5 |
| `d5e06a75-2ffa-46d1-9d48-e2843f5a3204` | UK | Freight Forwarding and Customs Brokerage | Accounts Receivable | head | 500 | 400 | 10 |
| `8c9e7235-1048-40ea-a541-abdb148eb3ef` | UK | Hospitals | Information Security | director | 500 | 425 | 6 |
| `f954f8d3-3c01-4b0a-a20e-e216684d31a6` | UK | IT Consulting and Systems Integration | Sales Operations | director | 500 | 500 | 7 |
| `21250e04-81a0-4ecd-af0d-98a8f00dc99f` | UK | Management Consulting | Business Development | director | 500 | 175 | 6 |
| `05294762-314d-4edf-997d-12e7cd5cf600` | UK | Management Consulting | Finance | CXO | 500 | 500 | 3 |
| `0e189fb1-eadf-4cc3-961a-c6fbbbe22ee4` | UK | Networking Equipment | Partner Enablement | head | 500 | 275 | 5 |
| `b8c6a0af-f699-48c0-b66d-e266f34fb909` | UK | SaaS | Demand Generation | director | 500 | 450 | 5 |
| `30a6c8d1-5c20-45e2-bf38-ce07992ac9b3` | UK | Software Publishing | Lifecycle Marketing | head | 500 | 475 | 3 |
| `8c49f92e-235b-4828-b8d1-a34a486ef02a` | UK | Specialty Retail | Workplace Technology | director | 500 | 200 | 4 |
| `e5b6e0eb-1fcf-41c7-83a7-c285de5af1cf` | UK | Streaming Media | Content Marketing | senior | 500 | 375 | 7 |
| `2c84fc76-6e9e-48c2-b38b-eb6175641910` | USA | Cloud Infrastructure and Hosting | Enterprise Sales | VP | 500 | 250 | 4 |
| `18ec35d8-2abe-4238-b8e1-828027cd0341` | USA | Cloud Infrastructure and Hosting | Network Operations | director | 500 | 125 | 6 |
| `2867d048-4be6-42a5-be5f-6f2a9f388a17` | USA | Commercial Banking | Information Technology | CXO | 500 | 500 | 3 |
| `125d943f-3e20-4704-8cd8-381b77f348ca` | USA | Consumer Electronics | Tax | director | 500 | 175 | 8 |
| `a4df7bda-58a9-46fe-be9b-6b5db240af9c` | USA | Cybersecurity Services | Sales Enablement | head | 500 | 325 | 10 |
| `4635eb8b-22ce-41cd-8f16-9cfe2dcaba96` | USA | E-commerce Retail | Lifecycle Marketing | mid | 500 | 275 | 8 |
| `caee6172-d677-4f00-a0ed-f2d9df371e6b` | USA | E-commerce Retail | Treasury | director | 500 | 150 | 7 |
| `c3c352b6-33e7-460a-af64-879af6d6795e` | USA | General Insurance | Enterprise Architecture | head | 500 | 450 | 7 |
| `3ce9c9ad-e934-4b24-a61a-c5ac70c6ae02` | USA | Hospitals | Human Resources | CXO | 500 | 500 | 3 |
| `5f740643-71c6-4f14-bf6c-e81224478943` | USA | Hotels and Resorts | People Operations | entry | 500 | 400 | 8 |
| `e3220e39-60ec-4c47-badd-d8cb22655fa6` | USA | Industrial Distribution | Accounts Payable | director | 500 | 475 | 8 |
| `01b347ca-572d-4ed0-ad46-54ef64d57434` | USA | IT Consulting and Systems Integration | Growth Marketing | VP | 500 | 300 | 6 |
| `96b4087f-80ea-4d81-a1fa-b1a24efd9ad2` | USA | SaaS | GTM | head | 500 | 500 | 3 |
| `98fb7e96-28de-4069-b5d0-8a41863166cd` | USA | SaaS | Marketing Operations | director | 500 | 200 | 7 |
| `53543acd-2a34-4a88-9fbc-8df6f9cd8ee5` | USA | Software Publishing | Infrastructure Engineering | VP | 500 | 350 | 8 |
| `7e85cc02-e204-4be1-9c89-a0743b753bcb` | USA | Software Publishing | Revenue Enablement | director | 500 | 350 | 3 |
| `ea5fdad4-168c-4774-bd9d-b356f0d20344` | USA | Technology Distribution | Deal Desk | head | 500 | 450 | 10 |
| `13981ff7-d35d-4c39-8b95-232111ba79b3` | USA | Telecommunications Carriers | Billing and Collections | director | 500 | 500 | 9 |
| `3d2d272a-c11a-48bd-9cb4-513d3bbc91c0` | USA | Warehousing and Fulfillment | Workforce Planning | head | 500 | 150 | 10 |

## Coverage by chunk

### 8f33f760-2ee2-4d9e-9e60-81fdcad93dd5

500 synthetic personas in India, Advertising Agencies, Performance Marketing; seniority: junior.

- Job titles: Paid Search Associate; Paid Social Coordinator; Performance Marketing Analyst.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 100 distinct synthetic employer IDs; 3 distinct job titles.

### c08e9234-f49c-4747-823a-9b0519b486d2

500 synthetic personas in India, Automotive Manufacturing, Enterprise Applications; seniority: head.

- Job titles: Head of Business Applications; Head of Enterprise Applications; Head of ERP Applications.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 175 distinct synthetic employer IDs; 3 distinct job titles.

### 1955aaa3-ef59-49fa-8cff-4299f522c81f

500 synthetic personas in India, Automotive Manufacturing, Learning and Development; seniority: mid.

- Job titles: Learning Partner; Learning Programme Manager; Technical Training Specialist.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 225 distinct synthetic employer IDs; 3 distinct job titles.

### 0347fdbc-27cb-4ef8-b86f-8d11de1bd47f

500 synthetic personas in India, Business Process Outsourcing, People Operations; seniority: director.

- Job titles: Director of Employee Operations; Director of Employee Services; Director of HR Operations; Director of HR Shared Services; Director of People Operations; Director of People Systems; Regional People Operations Director.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 325 distinct synthetic employer IDs; 7 distinct job titles.

### 6d6fcbb1-eedd-4b59-8c8c-757261d79334

500 synthetic personas in India, Cybersecurity Services, Demand Generation; seniority: head.

- Job titles: Head of ABM; Head of Demand Generation; Head of Demand Programmes; Head of Pipeline Marketing.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 375 distinct synthetic employer IDs; 4 distinct job titles.

### 8c9af8e0-1ef9-4a83-88a6-e31acbcee650

500 synthetic personas in India, General Insurance, Finance; seniority: VP.

- Job titles: VP of Finance; VP of Finance Operations; VP of Financial Control.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 425 distinct synthetic employer IDs; 3 distinct job titles.

### e027f973-afee-4dd8-8e5e-3155624f8c71

500 synthetic personas in India, Hospitals, Accounting; seniority: head.

- Job titles: Head of Accounting; Head of Financial Accounting; Head of Financial Control; Head of General Ledger.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 325 distinct synthetic employer IDs; 4 distinct job titles.

### fe13464d-2091-4a00-b9d4-02d6644ce057

500 synthetic personas in India, Industrial Machinery, Channel Sales; seniority: head.

- Job titles: Head of Channel Programmes; Head of Channel Sales; Head of Channel Strategy; Head of Dealer Development; Head of Dealer Sales; Head of Distributor Sales; Head of Industrial Channels; Head of Partner Sales; Head of Regional Channels.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 425 distinct synthetic employer IDs; 9 distinct job titles.

### 04de5efe-846f-4fd1-8de8-06ca451b2d83

500 synthetic personas in India, IT Consulting and Systems Integration, Human Resources; seniority: CXO.

- Job titles: Chief Human Resources Officer; Chief People and Culture Officer; Chief People Officer.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 500 distinct synthetic employer IDs; 3 distinct job titles.

### f39fd2c3-6f4e-4d25-9b5a-d2dad5ec6621

500 synthetic personas in India, IT Consulting and Systems Integration, Identity and Access Management; seniority: director.

- Job titles: Director of Access Assurance; Director of Access Operations; Director of Customer Identity; Director of Enterprise Identity; Director of Identity and Access Management; Director of Identity Engineering; Director of Identity Governance; Director of Identity Programmes; Director of Privileged Access; Director of Workforce Identity.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 275 distinct synthetic employer IDs; 10 distinct job titles.

### 2af60df2-c7a8-45fe-88ed-6c943f8ca026

500 synthetic personas in India, IT Consulting and Systems Integration, Talent Acquisition; seniority: VP.

- Job titles: VP of Campus Recruitment; VP of Experienced Hiring; VP of Global Recruiting; VP of Recruiting Operations; VP of Recruitment; VP of Talent Acquisition; VP of Talent Delivery; VP of Talent Sourcing; VP of Technical Recruiting.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 300 distinct synthetic employer IDs; 9 distinct job titles.

### 23179d35-234e-4073-87d2-d969498bd45a

500 synthetic personas in India, Payments and Merchant Services, Growth Marketing; seniority: head.

- Job titles: Head of Acquisition Marketing; Head of Digital Acquisition; Head of Growth Analytics; Head of Growth Campaigns; Head of Growth Experimentation; Head of Growth Marketing; Head of Growth Partnerships; Head of Growth Programmes; Head of Merchant Acquisition; Head of Paid Growth.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 200 distinct synthetic employer IDs; 10 distinct job titles.

### a3958b04-b405-42b0-a53d-9859a9ff90a4

500 synthetic personas in India, Payments and Merchant Services, Partnerships; seniority: VP.

- Job titles: VP of Banking Partnerships; VP of Distribution Partnerships; VP of Ecosystem Partnerships; VP of Merchant Partnerships; VP of Partner Development; VP of Partnerships; VP of Platform Partnerships; VP of Strategic Alliances.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 100 distinct synthetic employer IDs; 8 distinct job titles.

### 69eeec74-ed5f-422c-b5b2-56dd60da6f6c

500 synthetic personas in India, Road Freight, Business Systems; seniority: head.

- Job titles: Head of Business Automation; Head of Business Platforms; Head of Business Systems; Head of Commercial Systems; Head of Fleet Applications; Head of Logistics Applications; Head of Operations Systems; Head of Systems Integration; Head of Transport Systems.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 375 distinct synthetic employer IDs; 9 distinct job titles.

### deadb491-4f79-4c66-98b5-d50d7eb81ee8

500 synthetic personas in India, SaaS, Financial Planning and Analysis; seniority: head.

- Job titles: Head of Commercial FP&A; Head of Corporate Planning; Head of Financial Forecasting; Head of Financial Planning and Analysis; Head of Strategic Finance.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 225 distinct synthetic employer IDs; 5 distinct job titles.

### f207dedb-9e56-4e68-97e0-0a61be7f2b0a

500 synthetic personas in India, SaaS, GTM; seniority: head.

- Job titles: Head of GTM; Head of GTM Operations; Head of GTM Strategy.
- Cities / regions: Ahmedabad; Bengaluru; Chandigarh; Chennai; Gurugram; Hyderabad; Indore; Jaipur; Kochi; Kolkata; Mumbai; New Delhi; Noida; Pune.
- Company size bands (employees): 51–200; 201–500; 501–1,000; 1,001–5,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 500 distinct synthetic employer IDs; 3 distinct job titles.

### e5fcca04-07f7-4fe5-a04e-8ee47e189a94

500 synthetic personas in India, SaaS, Revenue Operations; seniority: director.

- Job titles: Director of Commercial Operations; Director of GTM Operations; Director of Revenue Operations; Director of Revenue Planning; Director of Revenue Systems.
- Cities / regions: Ahmedabad; Bengaluru; Chennai; Coimbatore; Gurugram; Hyderabad; Indore; Kochi; Kolkata; Mumbai; New Delhi; Pune.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 150 distinct synthetic employer IDs; 5 distinct job titles.

### 168908e0-b31d-4dd1-9377-f623fcec67aa

500 synthetic personas in UK, Architecture and Engineering Services, Talent Acquisition; seniority: head.

- Job titles: Head of Recruitment Operations; Head of Talent Acquisition; Head of Talent Sourcing; Head of Technical Recruitment.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 500 distinct synthetic employer IDs; 4 distinct job titles.

### f57ac1d2-95e0-4e78-9230-57e9e4c2baec

500 synthetic personas in UK, Asset and Wealth Management, Internal Audit; seniority: head.

- Job titles: Head of Audit Assurance; Head of Internal Audit; Head of Investment Audit; Head of Operational Audit; Head of Risk-Based Audit; Head of Technology Audit.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 250 distinct synthetic employer IDs; 6 distinct job titles.

### f6b7bd75-f829-4dc7-ab45-47517980aded

500 synthetic personas in UK, Business Process Outsourcing, Content Marketing; seniority: director.

- Job titles: Director of Brand Content; Director of Content Marketing; Director of Content Programmes; Director of Content Strategy; Director of Customer Stories; Director of Digital Content; Director of SEO Content; Director of Thought Leadership; Editorial Director.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 125 distinct synthetic employer IDs; 9 distinct job titles.

### 54962b0f-666c-44f0-92fd-ecd97609deae

500 synthetic personas in UK, Commercial Banking, Compensation and Benefits; seniority: director.

- Job titles: Director of Benefits; Director of Compensation; Director of Compensation and Benefits; Director of Total Reward; Reward Director.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 400 distinct synthetic employer IDs; 5 distinct job titles.

### 2817f180-ad9f-4cef-8c0c-5fc915e3713d

500 synthetic personas in UK, Commercial Banking, People Analytics; seniority: senior.

- Job titles: Lead People Analytics Consultant; Senior HR Data Analyst; Senior People Analyst; Senior People Insights Partner; Senior People Reporting Analyst; Senior Workforce Analyst.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 475 distinct synthetic employer IDs; 6 distinct job titles.

### ee53d124-340a-4d71-ab64-cf1c46c739d3

500 synthetic personas in UK, Commercial Construction, IT Operations; seniority: head.

- Job titles: Head of IT Infrastructure Operations; Head of IT Operations; Head of IT Service Delivery; Head of IT Support; Head of Site IT Operations.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 100 distinct synthetic employer IDs; 5 distinct job titles.

### d5e06a75-2ffa-46d1-9d48-e2843f5a3204

500 synthetic personas in UK, Freight Forwarding and Customs Brokerage, Accounts Receivable; seniority: head.

- Job titles: Head of Accounts Receivable; Head of Billing Disputes; Head of Cash Application; Head of Client Collections; Head of Collections; Head of Credit Control; Head of Order to Cash; Head of Receivables Operations; Head of Receivables Reporting; Head of Trade Receivables.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 400 distinct synthetic employer IDs; 10 distinct job titles.

### 8c9e7235-1048-40ea-a541-abdb148eb3ef

500 synthetic personas in UK, Hospitals, Information Security; seniority: director.

- Job titles: Director of Cyber Defence; Director of Information Risk; Director of Information Security; Director of Security Assurance; Director of Security Operations; Regional Information Security Director.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 425 distinct synthetic employer IDs; 6 distinct job titles.

### f954f8d3-3c01-4b0a-a20e-e216684d31a6

500 synthetic personas in UK, IT Consulting and Systems Integration, Sales Operations; seniority: director.

- Job titles: Director of Field Operations for Sales; Director of Sales Insights; Director of Sales Planning; Director of Sales Productivity; Director of Sales Systems; Regional Sales Operations Director; Sales Operations Director.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 500 distinct synthetic employer IDs; 7 distinct job titles.

### 21250e04-81a0-4ecd-af0d-98a8f00dc99f

500 synthetic personas in UK, Management Consulting, Business Development; seniority: director.

- Job titles: Director of Bid Development; Director of Business Development; Director of Client Development; Director of New Business; Director of Strategic Growth; Regional Business Development Director.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 175 distinct synthetic employer IDs; 6 distinct job titles.

### 05294762-314d-4edf-997d-12e7cd5cf600

500 synthetic personas in UK, Management Consulting, Finance; seniority: CXO.

- Job titles: Chief Financial Officer; Group CFO; Group Finance Director.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 500 distinct synthetic employer IDs; 3 distinct job titles.

### 0e189fb1-eadf-4cc3-961a-c6fbbbe22ee4

500 synthetic personas in UK, Networking Equipment, Partner Enablement; seniority: head.

- Job titles: Head of Channel Training; Head of Partner Certification; Head of Partner Enablement; Head of Partner Readiness; Head of Technical Partner Enablement.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 275 distinct synthetic employer IDs; 5 distinct job titles.

### b8c6a0af-f699-48c0-b66d-e266f34fb909

500 synthetic personas in UK, SaaS, Demand Generation; seniority: director.

- Job titles: Director of ABM; Director of Demand Generation; Director of Integrated Campaigns; Director of Pipeline Marketing; Regional Demand Generation Director.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 450 distinct synthetic employer IDs; 5 distinct job titles.

### 30a6c8d1-5c20-45e2-bf38-ce07992ac9b3

500 synthetic personas in UK, Software Publishing, Lifecycle Marketing; seniority: head.

- Job titles: Head of CRM Marketing; Head of Customer Marketing Automation; Head of Lifecycle Marketing.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 475 distinct synthetic employer IDs; 3 distinct job titles.

### 8c49f92e-235b-4828-b8d1-a34a486ef02a

500 synthetic personas in UK, Specialty Retail, Workplace Technology; seniority: director.

- Job titles: Director of Digital Workplace; Director of End User Computing; Director of Retail Workplace Systems; Director of Workplace Technology.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 200 distinct synthetic employer IDs; 4 distinct job titles.

### e5b6e0eb-1fcf-41c7-83a7-c285de5af1cf

500 synthetic personas in UK, Streaming Media, Content Marketing; seniority: senior.

- Job titles: Lead Content Producer; Senior Audience Editor; Senior Campaign Editor; Senior Content Marketing Manager; Senior Content Strategist; Senior Editorial Strategist; Senior SEO Content Strategist.
- Cities / regions: Belfast; Birmingham; Bristol; Cardiff; Edinburgh; Glasgow; Leeds; Liverpool; London; Manchester; Newcastle; Nottingham; Reading; Sheffield.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 375 distinct synthetic employer IDs; 7 distinct job titles.

### 2c84fc76-6e9e-48c2-b38b-eb6175641910

500 synthetic personas in USA, Cloud Infrastructure and Hosting, Enterprise Sales; seniority: VP.

- Job titles: Regional VP of Enterprise Sales; VP of Enterprise New Business; VP of Enterprise Sales; VP of Strategic Accounts.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 250 distinct synthetic employer IDs; 4 distinct job titles.

### 18ec35d8-2abe-4238-b8e1-828027cd0341

500 synthetic personas in USA, Cloud Infrastructure and Hosting, Network Operations; seniority: director.

- Job titles: Director of Backbone Operations; Director of Network Assurance; Director of Network Delivery; Director of Network Operations; Director of Network Reliability; Director of Network Services.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 125 distinct synthetic employer IDs; 6 distinct job titles.

### 2867d048-4be6-42a5-be5f-6f2a9f388a17

500 synthetic personas in USA, Commercial Banking, Information Technology; seniority: CXO.

- Job titles: Chief Information and Technology Officer; Chief Information Officer; Group CIO.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 500 distinct synthetic employer IDs; 3 distinct job titles.

### 125d943f-3e20-4704-8cd8-381b77f348ca

500 synthetic personas in USA, Consumer Electronics, Tax; seniority: director.

- Job titles: Director of Corporate Tax; Director of Indirect Tax; Director of International Tax; Director of Tax; Director of Tax Operations; Director of Tax Reporting; Director of Transfer Pricing; Regional Tax Director.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 175 distinct synthetic employer IDs; 8 distinct job titles.

### a4df7bda-58a9-46fe-be9b-6b5db240af9c

500 synthetic personas in USA, Cybersecurity Services, Sales Enablement; seniority: head.

- Job titles: Head of Enterprise Enablement; Head of Field Enablement; Head of Partner Sales Enablement; Head of Sales Coaching; Head of Sales Enablement; Head of Sales Onboarding; Head of Sales Readiness; Head of Sales Training; Head of Seller Development; Head of Technical Sales Enablement.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 325 distinct synthetic employer IDs; 10 distinct job titles.

### 4635eb8b-22ce-41cd-8f16-9cfe2dcaba96

500 synthetic personas in USA, E-commerce Retail, Lifecycle Marketing; seniority: mid.

- Job titles: CRM Campaign Manager; CRM Segmentation Manager; Customer Journey Manager; Email Marketing Manager; Lifecycle Automation Manager; Lifecycle Marketing Manager; Loyalty Campaign Manager; Retention Marketing Manager.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 275 distinct synthetic employer IDs; 8 distinct job titles.

### caee6172-d677-4f00-a0ed-f2d9df371e6b

500 synthetic personas in USA, E-commerce Retail, Treasury; seniority: director.

- Job titles: Director of Cash Management; Director of Corporate Treasury; Director of Liquidity; Director of Treasury; Director of Treasury Operations; Director of Treasury Risk; Regional Treasury Director.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 150 distinct synthetic employer IDs; 7 distinct job titles.

### c3c352b6-33e7-460a-af64-879af6d6795e

500 synthetic personas in USA, General Insurance, Enterprise Architecture; seniority: head.

- Job titles: Head of Architecture Governance; Head of Business Architecture; Head of Data Architecture; Head of Enterprise Architecture; Head of Integration Architecture; Head of Solution Architecture; Head of Technology Architecture.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 450 distinct synthetic employer IDs; 7 distinct job titles.

### 3ce9c9ad-e934-4b24-a61a-c5ac70c6ae02

500 synthetic personas in USA, Hospitals, Human Resources; seniority: CXO.

- Job titles: Chief Human Resources Officer; Chief People and Culture Officer; Chief People Officer.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 500 distinct synthetic employer IDs; 3 distinct job titles.

### 5f740643-71c6-4f14-bf6c-e81224478943

500 synthetic personas in USA, Hotels and Resorts, People Operations; seniority: entry.

- Job titles: Employee Services Assistant; HR Coordinator; HR Operations Trainee; HR Records Assistant; HR Services Associate; Onboarding Assistant; People Operations Assistant; People Services Coordinator.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 400 distinct synthetic employer IDs; 8 distinct job titles.

### e3220e39-60ec-4c47-badd-d8cb22655fa6

500 synthetic personas in USA, Industrial Distribution, Accounts Payable; seniority: director.

- Job titles: Director of Accounts Payable; Director of AP Shared Services; Director of Invoice Processing; Director of Payables Operations; Director of Payment Operations; Director of Procure to Pay; Director of Vendor Payments; Regional Accounts Payable Director.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 475 distinct synthetic employer IDs; 8 distinct job titles.

### 01b347ca-572d-4ed0-ad46-54ef64d57434

500 synthetic personas in USA, IT Consulting and Systems Integration, Growth Marketing; seniority: VP.

- Job titles: VP of Acquisition Marketing; VP of Client Acquisition; VP of Demand and Growth; VP of Digital Growth; VP of Growth Marketing; VP of Growth Programmes.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 300 distinct synthetic employer IDs; 6 distinct job titles.

### 96b4087f-80ea-4d81-a1fa-b1a24efd9ad2

500 synthetic personas in USA, SaaS, GTM; seniority: head.

- Job titles: Head of GTM; Head of GTM Operations; Head of GTM Strategy.
- Cities / regions: Atlanta, GA; Austin, TX; Boston, MA; Chicago, IL; Columbus, OH; Denver, CO; Minneapolis, MN; New York, NY; Philadelphia, PA; Portland, OR; Raleigh, NC; Salt Lake City, UT; San Francisco, CA; Seattle, WA.
- Company size bands (employees): 51–200; 201–500; 501–1,000; 1,001–5,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 500 distinct synthetic employer IDs; 3 distinct job titles.

### 98fb7e96-28de-4069-b5d0-8a41863166cd

500 synthetic personas in USA, SaaS, Marketing Operations; seniority: director.

- Job titles: Director of Campaign Operations; Director of Marketing Analytics; Director of Marketing Automation; Director of Marketing Data; Director of Marketing Operations; Director of Marketing Systems; Director of Marketing Technology.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 200 distinct synthetic employer IDs; 7 distinct job titles.

### 53543acd-2a34-4a88-9fbc-8df6f9cd8ee5

500 synthetic personas in USA, Software Publishing, Infrastructure Engineering; seniority: VP.

- Job titles: VP of Cloud Infrastructure; VP of Hosting Engineering; VP of Infrastructure Architecture; VP of Infrastructure Engineering; VP of Infrastructure Operations; VP of Infrastructure Reliability; VP of Platform Infrastructure; VP of Production Infrastructure.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 350 distinct synthetic employer IDs; 8 distinct job titles.

### 7e85cc02-e204-4be1-9c89-a0743b753bcb

500 synthetic personas in USA, Software Publishing, Revenue Enablement; seniority: director.

- Job titles: Director of Commercial Readiness; Director of GTM Enablement; Director of Revenue Enablement.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 350 distinct synthetic employer IDs; 3 distinct job titles.

### ea5fdad4-168c-4774-bd9d-b356f0d20344

500 synthetic personas in USA, Technology Distribution, Deal Desk; seniority: head.

- Job titles: Head of Bid Pricing; Head of Channel Deal Desk; Head of Commercial Approvals; Head of Commercial Terms; Head of Deal Desk; Head of Deal Governance; Head of Deal Operations; Head of Deal Structuring; Head of Enterprise Deal Desk; Head of Pricing Approvals.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 450 distinct synthetic employer IDs; 10 distinct job titles.

### 13981ff7-d35d-4c39-8b95-232111ba79b3

500 synthetic personas in USA, Telecommunications Carriers, Billing and Collections; seniority: director.

- Job titles: Director of Billing and Collections; Director of Billing Assurance; Director of Billing Operations; Director of Collections Strategy; Director of Credit and Collections; Director of Customer Billing; Director of Revenue Collections; Director of Revenue Recovery; Director of Subscriber Billing.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 201–500; 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established; Growth stage.
- Actual counts: 500 personas; 500 distinct synthetic employer IDs; 9 distinct job titles.

### 3d2d272a-c11a-48bd-9cb4-513d3bbc91c0

500 synthetic personas in USA, Warehousing and Fulfillment, Workforce Planning; seniority: head.

- Job titles: Head of Capacity Planning; Head of Fulfilment Workforce Planning; Head of Labour Analytics; Head of Labour Planning; Head of Network Labour Planning; Head of Peak Staffing; Head of Shift Planning; Head of Workforce Forecasting; Head of Workforce Planning; Head of Workforce Scheduling.
- Cities / regions: Atlanta; Austin; Boston; Charlotte; Chicago; Columbus; Dallas; Denver; Minneapolis; Nashville; Philadelphia; Phoenix; Pittsburgh; Portland; Raleigh; Seattle.
- Company size bands (employees): 501–1,000; 1,001–5,000; 5,001–10,000.
- Company stages: Established.
- Actual counts: 500 personas; 150 distinct synthetic employer IDs; 10 distinct job titles.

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
