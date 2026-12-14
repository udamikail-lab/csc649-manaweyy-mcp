-- Run once after importing the Manaweyy DOC database schema.
-- These are searchable metadata fields only; no image or OCR text is stored.
ALTER TABLE files
    ADD COLUMN matter_code VARCHAR(100) NULL,
    ADD COLUMN case_name VARCHAR(255) NULL,
    ADD COLUMN court_name VARCHAR(180) NULL,
    ADD COLUMN filing_date DATE NULL,
    ADD COLUMN nature_of_suit VARCHAR(150) NULL,
    ADD COLUMN document_type VARCHAR(100) NULL,
    ADD COLUMN tags VARCHAR(500) NULL;
