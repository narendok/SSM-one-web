BEGIN;

INSERT INTO public.permissions (key, module_key, label, description)
VALUES
  ('documents.bulk_move', 'documents', 'Bulk move Vault files',
   'Move files between eligible sibling folders within an assigned Vault scope.'),
  ('documents.bulk_tag', 'documents', 'Bulk tag Vault files',
   'Apply an active tag to files within an assigned Vault scope.')
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.access_role_permissions (role_id, permission_id)
SELECT role.id, permission.id
FROM public.access_roles AS role
CROSS JOIN public.permissions AS permission
WHERE role.name IN ('System Admin', 'Operations Lead')
  AND permission.key IN ('documents.bulk_move', 'documents.bulk_tag')
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMIT;
