# Relavo CRM

**A modern CRM platform built to simplify customer relationships and business operations.**

[Website](https://relavo.ro) · [Application](https://app.relavo.ro)

---

## About Relavo

Relavo is a modern Customer Relationship Management (CRM) platform designed to help businesses manage customers, organize sales processes, streamline communication, and improve productivity.

Built with a focus on simplicity, performance, and scalability, Relavo aims to bring essential business tools together in one unified workspace.

## Key Features

- **Customer Management** – Organize and manage customer information.
- **Sales Pipelines** – Track leads, opportunities, and sales progress.
- **Live Chat** – Communicate with website visitors through an integrated chat experience.
- **Email Management** – Centralize customer communication.
- **Business Automation** – Simplify repetitive workflows.
- **Modern Dashboard** – Access important business information in one place.
- **Subscription Management** – Flexible plans for different business needs.
- **Authentication** – Secure account access and user management.

*Feature availability depends on the current development stage.*

## Technology Stack

| Technology | Purpose |
|---|---|
| Next.js | Application framework |
| React | User interface |
| Supabase | Database and authentication |
| Stripe | Subscription payments |
| JavaScript | Application logic |
| CSS | Styling and responsive design |

## Project Structure

The project is organized around a modern Next.js application architecture.

```text
relavo-crm/
├── app/
├── public/
├── components/
├── lib/
├── styles/
├── supabase/
├── .gitignore
├── package.json
└── README.md
```

*The structure above is illustrative. Actual directories may vary depending on the current implementation.*

## Getting Started

### Requirements

- Node.js (compatible with the project's Next.js version)
- npm
- A Supabase project
- A Stripe account (if using payment functionality)

### Installation

Clone the repository:

```bash
git clone https://github.com/YOUR_USERNAME/relavo-crm.git
```

Navigate to the project:

```bash
cd relavo-crm
```

Install dependencies:

```bash
npm install
```

### Environment Configuration

Create a `.env.local` file in the project root.

Configure the environment variables required by your installation.

Typical examples:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=

CRON_SECRET=
```

Configure SMTP credentials separately if email functionality is enabled.

**Never commit real API keys, passwords, tokens, or production credentials to GitHub.**

### Development

Start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Production Build

```bash
npm run build
npm start
```

Make sure the corresponding scripts are configured in `package.json`.

---

## Deployment

Relavo is designed to run in a production environment with support for the following domains:

- Marketing website: https://relavo.ro
- CRM application: https://app.relavo.ro

Production deployment requires appropriate environment variables, database configuration, authentication settings, and payment integration configuration.

## Security

Security is an important part of the Relavo development process.

- Keep sensitive environment variables outside version control.
- Protect privileged database credentials.
- Apply appropriate authentication and authorization rules.
- Validate incoming requests.
- Secure payment-related operations and webhook endpoints.

## Development Status

Relavo is under active development. New features, improvements, and optimizations are continuously being introduced.

## License

Copyright © 2026 Relavo. All rights reserved.

Relavo is proprietary software. Unauthorized copying, redistribution, or commercial use is not permitted without explicit permission from the copyright holder.

---

**Relavo CRM**  
*Manage relationships. Simplify business.*  
https://relavo.ro
