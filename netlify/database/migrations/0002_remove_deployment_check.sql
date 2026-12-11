-- Remove only the temporary account created by the production sign-in check.
DELETE FROM auth.users
WHERE email LIKE 'verify\_%@accounts.gapcoding.invalid' ESCAPE '\'
  AND encode(sha256(convert_to(id::text || ':' || email, 'UTF8')), 'hex')
      = 'd1fec7f2be425df8c5f9305c779c3e933e4ecd020d838d3fc99ae12434d91606';
