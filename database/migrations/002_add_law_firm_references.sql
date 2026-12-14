-- Apply once after 001_add_case_metadata.sql.
-- Preserve legacy matter_code values because their meaning may be a firm reference or a docket number.
ALTER TABLE files
    ADD COLUMN firm_matter_id VARCHAR(100) NULL AFTER matter_code,
    ADD COLUMN client_reference VARCHAR(80) NULL AFTER firm_matter_id,
    ADD COLUMN court_case_number VARCHAR(120) NULL AFTER client_reference;
