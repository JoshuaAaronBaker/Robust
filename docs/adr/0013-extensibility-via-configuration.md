# Extensibility is configuration-only; no custom-field mechanism, no stage editing

Company growth and new service offerings are handled entirely through
**admin-managed configuration**: new Project/Production Types, new Client
Categories, new Catalog items, new Estimate/PO Templates, and new dropdown option
values within stages. The app deliberately does **not** provide an admin-defined
custom-field mechanism, nor admin editing of workflow stages.

This satisfies Robust's "add fields / new jobs as we grow" request: new services
are new type/category options, and "new fields" means new dropdown values — both
configuration, no code change and no new architecture.

## Considered and rejected

- **A JSONB `custom_fields` escape hatch on core entities** — considered as cheap
  insurance for future admin-defined fields, but not adopted, to keep the schema
  and UI simple. Revisit only if a concrete need for admin-defined fields appears.
- **Admin-configurable workflow stages** — rejected; reaffirms ADR 0002.
