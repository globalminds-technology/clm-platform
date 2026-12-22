-- 0019_unique_user_email
-- One email, one account across all organizations (sign-in looks users up by email alone).
-- Added only when no email is used twice yet: existing duplicates are listed, and the rule is
-- enforced in the application either way.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM users GROUP BY LOWER(email) HAVING COUNT(*) > 1) THEN
    RAISE NOTICE 'uq_users_email_ci not created: some emails are used by more than one account. Fix them, then run: CREATE UNIQUE INDEX uq_users_email_ci ON users (LOWER(email));';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_ci ON users (LOWER(email));
  END IF;
END $$;
