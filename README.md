# Radicacion Workflow Tester

React + TypeScript app to test the radicacion flow from your Postman collection:

1. Create submission (`CreateSubmission`) with:
   - persona (`PN` or `PJ`)
   - sector (select list)
   - subsector
   - other subjects
2. Load the required document checklist for the generated `submission_id`.
3. Upload each required document from checklist cards with the `SaveDocumentCommand` payload.

## Run

```bash
npm install
npm run dev
```

Default app URL: `http://localhost:5173`

## Expected backend

By default, the UI targets:

- `http://127.0.0.1:3000/radicacion-write/commands` for `CreateSubmission`
- `http://127.0.0.1:3000/radicacion-read/queries/required_documents_for_submission` for checklist
- Upload path defaults to `http://127.0.0.1:3000/radicacion-write/commands` but is editable in the UI

## SaveDocumentCommand payload used by upload cards

```json
{
  "command_type": "SaveDocument",
  "prospecto_id": "<uuid>",
  "credit_process_id": "<uuid>",
  "document_type_id": "<uuid>",
  "original_filename": "<filename>",
  "file_base64": "<base64-content>"
}
```

`file_base64` is produced in browser from selected file content.
