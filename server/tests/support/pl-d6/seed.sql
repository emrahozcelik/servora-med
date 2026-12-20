CREATE TEMP TABLE ids AS SELECT md5('org'||i)::uuid org, md5('staff'||i)::uuid staff, md5('admin'||i)::uuid admin, i FROM generate_series(1,2) i;
INSERT INTO organizations(id,name) SELECT org,'Test '||i FROM ids;
INSERT INTO users(id,organization_id,name,email,password_hash,role,is_active,must_change_password)
SELECT admin,org,'Test admin','admin'||i||'@example.test','!disabled','ADMIN',true,false FROM ids
UNION ALL SELECT staff,org,'Test staff','staff'||i||'@example.test','!disabled','STAFF',false,false FROM ids;
INSERT INTO staff_profiles(organization_id,user_id) SELECT org,staff FROM ids;
INSERT INTO conversations(id,organization_id,direct_key) SELECT org,org,'lab' FROM ids;
INSERT INTO messages(id,conversation_id,organization_id,sender_user_id,client_action_id,body,created_at)
SELECT id,org,org,staff,id::text,'synthetic',t FROM fixture JOIN ids ON i=n%2+1 WHERE k='S1';
INSERT INTO staff_confidential_notes(id,organization_id,staff_user_id,author_user_id,body,created_at)
SELECT id,org,staff,admin,'synthetic',t FROM fixture JOIN ids ON i=n%2+1 WHERE k='S2';
INSERT INTO audit_events(id,organization_id,subject_id,actor_user_id,subject_type,event_type,metadata,created_at)
SELECT id,org,staff,admin,'USER','USER_CREATED','{"label":"synthetic"}',t FROM fixture JOIN ids ON i=n%2+1 WHERE k like 'S3%' AND dep IS NULL;
INSERT INTO processed_actions(id,organization_id,user_id,client_action_id,operation_key,status,status_code,response_body,created_at,completed_at)
SELECT id,org,staff,id::text,'lab','completed',200,'{"label":"synthetic","result":"ok"}',t,t FROM fixture JOIN ids ON i=n%2+1 WHERE k='S4-retry';
INSERT INTO realtime_events(organization_id,event_type,entity_type,entity_id,audience_user_ids,resource_keys,created_at)
SELECT org,'notification.state_changed','notification-center',id,array[staff],array['notifications'],t FROM fixture JOIN ids ON i=n%2+1 WHERE k='S4-event';
INSERT INTO backup_runs(id,status,origin,scope,retention_class,created_by,created_at,completed_at)
SELECT id,'SUCCESS',case k when 'S6-manual' then 'MANUAL' when 'S6-pre' then 'PRE_RESTORE' else 'SCHEDULED' end,'DATABASE',
case k when 'S6-pre' then 'PRE_RESTORE' else upper(substr(k,4)) end,admin,t,t FROM fixture JOIN ids ON i=1 WHERE k like 'S6%';
INSERT INTO job_cards(organization_id,type,status,title,assigned_to,created_by,accepted_at,accepted_by,started_at,staff_completed_at,staff_completed_by,manager_approved_at,manager_approved_by)
SELECT org,'GENERAL_TASK','COMPLETED','Test '||j,staff,admin,'2022-01-01',staff,'2022-01-02','2022-01-03',staff,'2022-01-04',admin FROM ids CROSS JOIN generate_series(1,4) j;

-- One address is still reserved. The other was explicitly allocated to a new identity.
INSERT INTO users(id, organization_id, name, email, password_hash, role, is_active, must_change_password, version)
SELECT former, org, 'Ayrılan personel · ' || left(encode(sha256(uuid_send(org) || uuid_send(former)), 'hex'), 12),
       'retired-' || former || '@staff.invalid', '!offboarded', 'STAFF', false, false, i+1
FROM (SELECT ids.*, md5('exit'||i)::uuid former FROM ids) x;

INSERT INTO audit_events(id, organization_id, subject_id, actor_user_id, subject_type, event_type, metadata, created_at)
SELECT CASE WHEN i=1 THEN f.id ELSE md5('prior-exit')::uuid END, org, u.id, admin, 'USER', 'USER_OFFBOARDED',
       jsonb_build_object('alias', u.email, 'addressReservationVersion', 2, 'addressDigest',
         encode(sha256(uuid_send(u.id) || convert_to(
           CASE WHEN i=1 THEN 'reserved@example.test' ELSE 'allocated@example.test' END, 'UTF8')), 'hex')),
       f.t - CASE WHEN i=1 THEN interval '0' ELSE interval '1 day' END
FROM ids JOIN users u ON u.id=md5('exit'||i)::uuid
CROSS JOIN fixture f WHERE f.dep='reservation';

INSERT INTO users(id, organization_id, name, email, password_hash, role)
SELECT md5('holder')::uuid, org, 'New holder', 'allocated@example.test', '!disabled', 'STAFF'
FROM ids WHERE i=2;
INSERT INTO audit_events(id, organization_id, subject_id, actor_user_id, subject_type, event_type, metadata, created_at)
SELECT f.id, org, md5('holder')::uuid, admin, 'USER', 'USER_CREATED',
       jsonb_build_object('reassignEmailFromUserId', md5('exit2')::uuid), f.t
FROM ids CROSS JOIN fixture f WHERE i=2 AND f.dep='BR7';
