# Insta Ops

Build a complete mobile-first PWA called InstaOps Manager for managing multiple Instagram accounts and employee workflows.



IMPORTANT: Build a working application, not just a landing page or static UI. Keep the design modern, premium, fast and easy to use on mobile. Do not use a spreadsheet-style interface.



1. Main experience



- Login screen and role-based dashboard.

- Home screen shows assigned Instagram accounts in a clean, searchable contact-style list.

- Each account card shows username, internal account ID, assigned employee and colored status labels.

- Tapping a card opens an account details page where authorized users can edit fields.

- Add bottom navigation: Home, Funding, Reports, Profile.

- Support mobile home-screen installation as a PWA.



2. Account information



Each account must have:



- Internal ID, Instagram username and profile URL.

- Assigned employee, team leader, account manager and ads manager.

- Account status: Perfect, Working, Disabled, Checkpoint, Message Restriction, Suspended, Verification Required, Error.

- Ads status: Active, Not Running, Ad Error, Restricted, Review.

- Funding status: Funded, Need Funds, Pending, Funding Error.

- Notes, error description, last updated time and updated-by user.



3. Roles and permissions



Implement these roles:



- Admin: manage all accounts, employees, teams, assignments and settings.

- Team Leader: manage and view assigned team members and their accounts.

- Account Manager: view and manage accounts assigned to them.

- Ads Manager: update ads statuses for authorized accounts.

- Funding Manager: view funding requests and approve or mark them funded.

- Employee: view and update only assigned accounts and submit funding requests.



Enforce permissions in the backend, not only by hiding buttons in the UI.



4. Funding workflow



- Employees can request funds for an account with amount and reason.

- Funding Manager sees a pending request queue.

- Funding Manager can approve, reject or mark funds as completed.

- Record who handled the request and when.

- Show pending requests and notifications on the dashboard.

- Provide swipe actions where practical, with visible buttons as an accessible alternative.



5. Dashboard and reports



- Total accounts and counts by account, ads and funding status.

- Employee-wise and team-wise summaries.

- Daily activity log showing old status, new status, account, changed by and timestamp.

- Filters for date, employee, team and status.

- Export reports to CSV.

- Show live updates when data changes.



6. Backend and security



Use Supabase for authentication and PostgreSQL database. Create appropriate tables, relationships, indexes and Row Level Security policies. Include profiles, teams, account assignments, Instagram accounts, funding requests and activity logs.



Use real authentication and secure role checks. Validate all database operations. Do not expose service-role keys in frontend code. Do not store Instagram passwords, backup codes, cookies or session tokens in plaintext.



7. Design



Use a premium dark navy/charcoal interface with restrained accent colors, clear typography, rounded cards, status chips, simple charts and responsive layouts. Prioritize Android mobile usability. Make the account list compact and the details page easy to edit.



8. Build sequence



First create the complete UI and navigation with realistic demo data. Then connect Supabase authentication and database. Next implement permissions, funding workflow, activity logs, reports and PWA installation. Finally test every role and workflow, fix errors and provide setup/deployment instructions.



Do not claim a feature is complete unless it works. Keep the project within free-tier services where possible. Start building now.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://insta-ops.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/403eed5b-4e3a-4a31-b401-819b5c34e39c).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
