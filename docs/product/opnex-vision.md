# OPNEX vision reference (2026-12-01)

**OPNEX — Bütünleşik Kurumsal Operasyon Yönetim Platformu**

*Integrated Enterprise Operations Management Platform*

This is the product category OPNEX uses for brand, positioning and future
product design. It names the direction; it does not widen the accepted product
scope described below.

**Status:** strategy reference, non-authoritative. Accepted with
[DECISIONS.md PROD-001](../../DECISIONS.md#prod-001--opnex-product-name).
It grants no implementation, scope, migration or release authority. Scope stays
with [PRODUCT_REQUIREMENTS.md](../../PRODUCT_REQUIREMENTS.md),
[AGENTS.md §0 and §13](../../AGENTS.md) and DECISIONS.md MOD-001.

Source: [OPNEX — Ürün Vizyonu, Mimari ve Tasarım Rehberi (PDF, 11 pages)](OPNEX_Urun_Vizyonu_Mimari_ve_Tasarim_Rehberi.pdf).
This page summarizes it for agents and records where it meets current contracts.

## Summary

| Topic | Vision | Current owner and limit |
| --- | --- | --- |
| Positioning | OPNEX is neither only an ERP nor only a CRM: it connects customer relationships, enterprise resources, workforce planning and workflows in one operational context. | Current scope remains medical and dental B2B operations (AGENTS.md §0, PRODUCT.md). Sector adaptability is a direction, not accepted scope. |
| Architecture | One shared operations core (identity and permissions, canonical records, JobCard lifecycle, module registry, shared API and command contracts) with domain modules on top. A module links to another module's canonical record and never copies it. | MOD-001 and MOD-003. Warehouse/stock, maintenance and preliminary accounting are research candidates only; AGENTS.md §13 still requires explicit approval for full warehouse or accounting modules. |
| Connected workflows | Value forms between modules. Customer visit example: customer context → job plan → field execution → submission with a follow-up proposal where applicable → manager review → follow-up job. | JOB-008: in a `SALES_MEETING` with `CUSTOMER_VISIT` or `FOLLOW_UP` engagement, a `POSITIVE` or reasoned `FOLLOW_UP_REQUIRED` outcome requires a proposal at submission; the child job is created only by approval. |
| Intervention approach | See the state, evaluate the decision with the existing manager form, verify the result, keep risk ordering inside its queue. | JOB-014, JOB-015, JOB-016 and the Connected Workflows UI gate. |
| Customers 2.0 | Customer 360°: past visits, sales and products, linked jobs, responsible staff, calendar and deliveries around one canonical customer record; duplicate prevention; visible ownership. | Target experience, not a statement of shipped behavior. The current customer detail has no activate/deactivate decision. New behaviors need their own decision and acceptance. |
| Design | Shared language, domain-specific experience; dashboard as an operations center; standard list versus operational queue; decision surfaces chosen by the decision's shape; previews are not receipts. | DESIGN.md "Screen principles and screen types" and UI-007. |
| Quality | Seven AppShell modes, 44×44 targets, real AppShell evidence with source SHA; green CI alone is not UI acceptance; old handoffs are historical context. | UI-001, UI-003, the Connected Workflows UI gate. |
| Rollout | First candidates: calendar job plan edit and linked follow-up creation; later: staff offboarding, duplicate review, manager approval; future modules by need. | Candidates only (DESIGN.md). Each needs its own slice, acceptance and evidence. |

For the accepted product direction, see the [OPNEX product constitution](opnex-constitution.md). For everyday workflow design, use the [OPNEX application principles](../../PRODUCT.md#opnex-genel-uygulama-ilkeleri) and the [interaction rules](../../DESIGN.md#decisions-and-user-effort). These connect the product vision to the work a user must actually do.

## Glossary

ERP and CRM are software categories, not alternatives; SAP is a vendor and
product family. Supporting capability areas used in the vision: WFM (workforce
management), BPM (business process management), BI (business intelligence) and
MDM (master data management).
