# Model de date (P0 + P1)

Convenții: `id uuid PK default gen_random_uuid()`; `organization_id uuid NOT NULL` pe tot ce e de business; `created_at/updated_at timestamptz`; `created_by`; `deleted_at` (ștergere logică) unde istoricul contează; bani = `*_minor bigint` + `currency char(3)`.
Index implicit pe orice FK și pe `(organization_id, …)` pentru listări. RLS activ pe toate tabelele; politica de bază: `is_org_member(organization_id)` + `has_permission(...)`.

## Identitate și SaaS (P0)
| Tabel | Câmpuri cheie | Ștergere | Acces |
|---|---|---|---|
| profiles | user_id (=auth.users.id), display_name, locale, theme | cascade din auth | propriu |
| organizations | name, legal_name, cui, reg_com, address, industry, currency, timezone, locale, onboarding_state jsonb | logic | membri (citire), owner/admin (scriere) |
| memberships | organization_id, user_id, role, visibility_scope, status; UNIQUE(org,user) | restrict (dezactivare) | membri; admin gestionează |
| invitations | org, email, role, token_hash, expires_at, accepted_at, revoked_at | expirare | admin; acceptare prin token |
| role_permissions | role, module, action, scope(own/team/org) | — | citire membri; scriere doar migrații |
| teams, team_members | pentru vizibilitate „echipă" | cascade | admin |
| plans | code, limits jsonb, rights jsonb (editabil din admin) | — | citire publică |
| subscriptions | org, plan_id, stripe_customer_id, stripe_subscription_id, status, current_period_end, grace_until, read_only_since | — | owner/admin citesc; scrie doar webhook |
| entitlements | org, key, value, source(plan/admin/trial), granted_by | — | citire membri |
| billing_events | stripe_event_id UNIQUE, type, payload, processed_at | — | doar service role (idempotență) |
| platform_admins | user_id PK, granted_by | — | doar service role |
| audit_logs | org nullable, actor, action, entity, entity_id, diff, ip, correlation_id | append-only (fără UPDATE/DELETE) | admin org; platform admin |
| notifications | org, user_id, type, entity ref, read_at | retenție | propriu |
| files | org, bucket_path, entity ref, size, mime, uploaded_by | logic + curățare | după entitatea părinte |
| usage_events | org, metric, qty, at | retenție | admin |
| jobs / job_attempts | org, type, payload, run_at, attempts, idempotency_key UNIQUE, status, last_error | retenție | service role |

## CRM (P1)
| Tabel | Câmpuri cheie | Note |
|---|---|---|
| companies | name, cui, reg_com, website, owner_id, source, status | UNIQUE parțial (org, cui) unde cui nu e null |
| contacts | first/last name, position, owner_id, source, status | |
| contact_emails / contact_phones | value, normalized_value, is_primary | telefoane ca text E.164, niciodată numeric |
| contact_company_links | contact_id, company_id, role, is_primary | FK compuse cu org |
| addresses | entity ref, kind, line1.., country | |
| tags, taggings | | |
| custom_field_definitions / values | (P1 minim, P3 extins) | |
| leads | contact/company ref sau date brute, source, owner_id, status, converted_at, converted_opportunity_id | conversia într-o tranzacție, idempotentă |
| duplicate_candidates | entity pair, score, reasons, status | propune, nu fuzionează automat |

## Vânzări
| Tabel | Câmpuri cheie |
|---|---|
| pipelines, stages | position, is_won, is_lost, required_fields jsonb |
| loss_reasons | label, active |
| opportunities | title, company_id, contact_id, pipeline_id, stage_id, value_minor, currency, owner_id, expected_close_date, next_step, next_step_due, lost_reason_id, won_at, version |
| opportunity_items | product_id, qty, unit_price_minor, discount_bp, tax_bp |
| stage_history | opportunity_id, from, to, at, by |

## Activități
| Tabel | Câmpuri cheie |
|---|---|
| tasks | title, description, assignee_id, due_at, priority, status, entity ref, recurrence |
| promises | promised_by (internal/client), promised_to, what, due_date, internal_owner_id, source, status(open/fulfilled/postponed/cancelled), evidence, entity ref |
| promise_events | promise_id, kind, reason, old_due, new_due, at, by — istoricul nu se suprascrie |
| notes | entity ref, body, visibility(internal) |
| activity_timeline | vedere/eveniment unificat pe client |

## Comercial
| Tabel | Câmpuri cheie |
|---|---|
| products | name, sku?, unit, price_minor, cost_minor, currency, tax_bp, category, active |
| quotes | number (secvență per org: tabel `org_counters` cu lock), company/contact, opportunity_id, current_version_id, status |
| quote_versions | quote_id, version_no, items snapshot, totals, valid_until, terms, sent_at, **imutabil după trimitere** (trigger) |
| quote_items | quote_version_id, description, qty, unit_price_minor, discount_bp, tax_bp, line totals |
| quote_acceptances | quote_version_id, accepted_by_name, email, at, ip, token_id |
| public_links | token_hash, resource, expires_at, revoked_at |
| change_requests | quote_id, reason, delta_minor, delta_days, proposed_version_id, status, approved_by, approved_at |

Stări ofertă: draft → sent → accepted | declined | expired | superseded. Trimisă = nemodificabilă; editarea creează `quote_versions` nou și marchează versiunea veche `superseded`, fără a atinge acceptarea înregistrată.

## Execuție
projects (opportunity_id **UNIQUE** ⇒ un singur proiect per oportunitate câștigată), milestones, checklist_templates, checklist_items (cu `waived_by/reason` pentru excepții), time_entries, direct_costs, project_blockers.

## Financiar (manual în MVP)
external_invoices (provider, external_id, number, company_id, currency, total_minor, due_date, status, doc_url, last_synced_at, source=manual|synced), payments, invoice_payment_allocations.

## Import
imports (entity, status, strategy), import_rows (row_no, raw jsonb, errors jsonb, result), permite raport pe rând și anulare de lot.

## Politici de ștergere
Entități cu istoric comercial (clienți, oferte, proiecte, facturi): ștergere logică; `ON DELETE RESTRICT` pe FK-uri comerciale; ștergerea unei organizații = proces separat, auditat, cu export prealabil.
