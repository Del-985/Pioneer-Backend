-- Legacy raw reset credentials are no longer safe to honor.
UPDATE password_reset_tokens SET consumed_at=now() WHERE consumed_at IS NULL;
UPDATE notification_outbox
SET payload=payload-'resetToken'-'sealedResetToken',
    last_error=NULL,
    status=CASE WHEN status IN ('pending','failed','processing') THEN 'cancelled' ELSE status END
WHERE template_key='password_reset';
