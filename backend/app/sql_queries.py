"""Named parameterized SQL. Repository owns IO; services use these query names."""
QUERIES = {'admin_service__approve_asset__1': 'SELECT * FROM model_assets WHERE id=%s FOR UPDATE',
 'admin_service__approve_asset__2': 'UPDATE model_assets SET '
                                    "status='approved',reviewed_by=%s,validation_report=%s WHERE id=%s",
 'admin_service__asset_create__1': 'INSERT INTO '
                                   'model_assets(id,owner_user_id,object_key,sha256,platform,format,geometry_hash,uploaded_by) '
                                   "VALUES(%s,%s,%s,%s,'android','glb',%s,%s)",
 'admin_service__asset_put__1': 'SELECT * FROM model_assets WHERE id=%s AND uploaded_by=%s FOR UPDATE',
 'admin_service__asset_validate__1': 'SELECT * FROM model_assets WHERE id=%s AND uploaded_by=%s FOR UPDATE',
 'admin_service__asset_validate__2': 'UPDATE model_assets SET '
                                     "status='validated',object_key=%s,validation_report=%s WHERE id=%s",
 'admin_service__asset_validate__3': "UPDATE model_assets SET status='rejected',validation_report=%s WHERE "
                                     'id=%s',
 'admin_service__assets__1': 'SELECT id,platform,format,status,uploaded_by,reviewed_by FROM model_assets '
                             'ORDER BY id LIMIT 100',
 'admin_service__audit__1': 'INSERT INTO audit_events(actor_user_id,action,entity_id) VALUES(%s,%s,%s)',
 'admin_service__measure__1': 'INSERT INTO '
                              'product_measurements(id,sale_style_id,version,measurements_mm,source_unit,confirmed_by,confirmed_at,evidence_key) '
                              "VALUES(%s,%s,%s,%s,'mm',%s,now(),%s)",
 'admin_service__release_approve__1': 'SELECT * FROM sku_asset_releases WHERE id=%s FOR UPDATE',
 'admin_service__release_approve__2': 'UPDATE sku_asset_releases SET '
                                      "status='approved',approved_by=%s,approved_at=now() WHERE id=%s",
 'admin_service__release_create__1': "SELECT * FROM model_assets WHERE id=%s AND status='approved'",
 'admin_service__release_create__2': 'SELECT * FROM product_measurements WHERE id=%s AND sale_style_id=%s '
                                     'AND confirmed_by IS NOT NULL',
 'admin_service__release_create__3': 'INSERT INTO '
                                     'sku_asset_releases(id,sale_style_id,version,android_asset_id,measurement_id,material_variant,manifest,created_by) '
                                     'VALUES(%s,%s,%s,%s,%s,%s,%s,%s)',
 'admin_service__release_publish__1': 'SELECT * FROM sku_asset_releases WHERE id=%s AND status IN '
                                      "('approved','published') FOR UPDATE",
 'admin_service__release_publish__2': "UPDATE sku_asset_releases SET status='published' WHERE id=%s",
 'admin_service__release_publish__3': 'UPDATE sale_styles SET published_release_id=%s WHERE id=%s',
 'admin_service__tasks__1': 'SELECT task_id,reason,created_at,resolved_at FROM manual_task_queue ORDER BY '
                            'created_at DESC LIMIT 100',
 'media_service__complete__1': 'SELECT id,status FROM generation_tasks WHERE media_id=%s',
 'media_service__complete__2': "UPDATE media SET status='accepted',accepted_key=%s,validation_report=%s "
                               'WHERE id=%s',
 'media_service__complete__3': "UPDATE generation_tasks SET status='accepted',updated_at=now() WHERE id=%s",
 'media_service__complete__4': "UPDATE media SET status='rejected',validation_report=%s WHERE id=%s",
 'media_service__complete__5': 'UPDATE generation_tasks SET '
                               "status='failed',error_code='MEDIA_REJECTED',updated_at=now() WHERE id=%s",
 'media_service__create__1': 'SELECT id FROM users WHERE id=%s FOR NO KEY UPDATE',
 'media_service__create__2': 'INSERT INTO '
                             'media(id,owner_user_id,operation_id,payload_hash,purpose,object_key,expected_bytes,expected_sha256) '
                             'VALUES(%s,%s,%s,%s,%s,%s,%s,%s)',
 'media_service__create__3': 'INSERT INTO generation_tasks(id,owner_user_id,media_id) VALUES(%s,%s,%s)',
 'media_service__create__4': 'SELECT id FROM generation_tasks WHERE media_id=%s',
 'media_service__local_download__1': "SELECT * FROM media WHERE id=%s AND status='accepted'",
 'media_service__submit__1': 'SELECT * FROM generation_tasks WHERE media_id=%s FOR UPDATE',
 'media_service__submit__2': 'UPDATE generation_tasks SET '
                             "status='queued',target_memory_id=%s,updated_at=now() WHERE id=%s",
 'media_service__submit__3': 'UPDATE memories SET task_id=%s WHERE id=%s',
 'media_service__submit__4': "INSERT INTO outbox(id,topic,entity_id,payload) VALUES(%s,'generation',%s,%s) "
                             'ON CONFLICT(topic,entity_id) DO NOTHING',
 'memory_delete_update': 'UPDATE memories SET deleted_at=now(),version=version+1 WHERE id=%s',
 'note_read_update': 'UPDATE notes SET read_at=COALESCE(read_at,now()) WHERE id=%s',
 'services__activate__1': 'SELECT id FROM users WHERE id=%s FOR NO KEY UPDATE',
 'services__activate__10': 'INSERT INTO pots(id,activation_id,owner_user_id,sale_style_id) '
                           'VALUES(%s,%s,%s,%s)',
 'services__activate__11': 'INSERT INTO entitlement_grants(id,owner_user_id,activation_id,grant_kind) '
                           "VALUES(%s,%s,%s,'activation')",
 'services__activate__12': 'INSERT INTO story_instances(id,activation_id,owner_user_id) VALUES(%s,%s,%s)',
 'services__activate__13': 'UPDATE activation_verifications SET consumed_at=now() WHERE token_digest=%s',
 'services__activate__14': 'INSERT INTO characters(id,owner_user_id,ip_id) VALUES(%s,%s,%s)',
 'services__activate__2': 'SELECT payload_hash,result FROM activations WHERE owner_user_id=%s AND '
                          'operation_id=%s',
 'services__activate__3': 'SELECT * FROM activation_verifications WHERE token_digest=%s AND owner_user_id=%s '
                          'FOR UPDATE',
 'services__activate__4': 'SELECT * FROM nfc_cards WHERE id=%s FOR UPDATE',
 'services__activate__5': 'SELECT * FROM sale_styles WHERE id=%s',
 'services__activate__6': 'SELECT id FROM activations WHERE owner_user_id=%s AND series_id=%s AND ip_id=%s '
                          'AND sale_style_id=%s',
 'services__activate__7': 'SELECT id FROM characters WHERE owner_user_id=%s AND ip_id=%s',
 'services__activate__8': 'UPDATE nfc_cards SET owner_user_id=%s,bound_at=now() WHERE id=%s',
 'services__activate__9': 'INSERT INTO '
                          'activations(id,owner_user_id,card_id,sale_style_id,series_id,ip_id,character_id,operation_id,payload_hash,result) '
                          'VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)',
 'services__apply_delta__1': 'INSERT INTO '
                             'stock_ledger(id,owner_user_id,pantry_item_id,unit,delta_units,ledger_type,operation_id,meal_id,usage_version,reason) '
                             'VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)',
 'services__apply_delta__2': 'UPDATE pantry_items SET balance_units=balance_units+%s,version=version+1 WHERE '
                             'id=%s',
 'services__auth_rate_allowed__1': 'INSERT INTO rate_limit_buckets(bucket_key,window_start,hits) '
                                   "VALUES(%s,date_trunc('minute',now()),1) ON CONFLICT(bucket_key) DO "
                                   'UPDATE SET hits=CASE WHEN '
                                   "rate_limit_buckets.window_start=date_trunc('minute',now()) THEN "
                                   'rate_limit_buckets.hits+1 ELSE 1 '
                                   "END,window_start=date_trunc('minute',now()) RETURNING hits",
 'services__authenticate__1': 'SELECT u.*,s.id AS session_id FROM sessions s JOIN users u ON '
                              'u.id=s.owner_user_id WHERE s.access_digest=%s AND s.revoked_at IS NULL AND '
                              's.access_expires_at>now()',
 'services__dev_login__1': 'SELECT id FROM users WHERE id=%s',
 'services__health__1': 'SELECT 1',
 'services__logout__1': 'UPDATE sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE id=%s AND '
                        'owner_user_id=%s',
 'services__meal_create__1': 'SELECT id FROM users WHERE id=%s FOR NO KEY UPDATE',
 'services__meal_create__2': 'SELECT business_timezone FROM users WHERE id=%s',
 'services__meal_create__3': 'INSERT INTO '
                             'meals(id,owner_user_id,operation_id,payload_hash,media_id,eaten_at,business_timezone) '
                             'VALUES(%s,%s,%s,%s,%s,%s,%s)',
 'services__meal_create__4': 'INSERT INTO memories(id,owner_user_id,meal_id,media_id) VALUES(%s,%s,%s,%s)',
 'services__meal_create__5': 'SELECT id FROM memories WHERE meal_id=%s',
 'services__meal_finish__1': 'UPDATE meals SET finished_result=%s WHERE id=%s',
 'services__meal_usage__1': 'SELECT payload_hash,response FROM meal_usage_operations WHERE owner_user_id=%s '
                            'AND operation_id=%s',
 'services__meal_usage__2': 'UPDATE meals SET usage_version=%s WHERE id=%s',
 'services__meal_usage__3': 'INSERT INTO '
                            'meal_usage_operations(owner_user_id,operation_id,meal_id,payload_hash,response) '
                            'VALUES(%s,%s,%s,%s,%s)',
 'services__meal_usage__4': 'INSERT INTO meal_usages(meal_id,pantry_item_id,owner_user_id,quantity_units) '
                            'VALUES(%s,%s,%s,%s) ON CONFLICT(meal_id,pantry_item_id) DO UPDATE SET '
                            'quantity_units=EXCLUDED.quantity_units',
 'services__meal_usage__5': 'SELECT * FROM meal_usages WHERE meal_id=%s',
 'services__new_session__1': 'INSERT INTO '
                             'sessions(id,owner_user_id,family_id,access_digest,refresh_digest,access_expires_at,refresh_expires_at) '
                             'VALUES(%s,%s,%s,%s,%s,%s,%s)',
 'services__nfc_challenge__1': "SELECT id FROM nfc_cards WHERE reference_digest=%s AND status='issued'",
 'services__nfc_challenge__2': 'INSERT INTO activation_challenges(id,owner_user_id,card_id,nonce,expires_at) '
                               'VALUES(%s,%s,%s,%s,%s)',
 'services__nfc_verify__1': 'SELECT * FROM activation_challenges WHERE id=%s AND owner_user_id=%s FOR UPDATE',
 'services__nfc_verify__2': 'SELECT * FROM nfc_cards WHERE id=%s',
 'services__nfc_verify__3': 'SELECT id FROM activations WHERE owner_user_id=%s AND sale_style_id=%s',
 'services__nfc_verify__4': 'INSERT INTO '
                            'activation_verifications(token_digest,owner_user_id,card_id,challenge_id,expires_at) '
                            'VALUES(%s,%s,%s,%s,%s)',
 'services__nfc_verify__5': 'UPDATE activation_challenges SET used_at=now() WHERE id=%s',
 'services__note_send__1': 'SELECT id FROM users WHERE id=%s FOR NO KEY UPDATE',
 'services__note_send__2': 'INSERT INTO notes(id,owner_user_id,character_id,body,operation_id,payload_hash) '
                           'VALUES(%s,%s,%s,%s,%s,%s)',
 'services__note_send__3': 'INSERT INTO reply_jobs(note_id,available_at) VALUES(%s,%s)',
 'services__note_send__4': 'SELECT business_timezone FROM users WHERE id=%s',
 'services__pantry_adjust__1': 'SELECT * FROM stock_operations WHERE owner_user_id=%s AND operation_id=%s',
 'services__pantry_adjust__2': 'INSERT INTO '
                               'stock_operations(owner_user_id,operation_id,payload_hash,response) '
                               'VALUES(%s,%s,%s,%s)',
 'services__pantry_create__1': 'SELECT id FROM users WHERE id=%s FOR NO KEY UPDATE',
 'services__pantry_create__2': 'INSERT INTO '
                               'pantry_items(id,owner_user_id,name,unit,operation_id,payload_hash) '
                               'VALUES(%s,%s,%s,%s,%s,%s)',
 'services__refresh__1': 'SELECT * FROM sessions WHERE refresh_digest=%s FOR UPDATE',
 'services__refresh__2': 'SELECT family_id FROM consumed_refresh_tokens WHERE digest=%s',
 'services__refresh__3': 'INSERT INTO consumed_refresh_tokens(digest,family_id) VALUES(%s,%s) ON CONFLICT DO '
                         'NOTHING',
 'services__refresh__4': 'UPDATE sessions SET revoked_at=now() WHERE id=%s',
 'services__refresh__5': 'UPDATE sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE family_id=%s',
 'services__run__1': "SET LOCAL lock_timeout='5s'",
 'services__run__2': 'INSERT INTO idempotency_records(owner_user_id,scope,key,payload_hash) '
                     'VALUES(%s,%s,%s,%s) ON CONFLICT DO NOTHING',
 'services__run__3': 'SELECT * FROM idempotency_records WHERE owner_user_id=%s AND scope=%s AND key=%s FOR '
                     'UPDATE',
 'services__run__4': 'UPDATE idempotency_records SET http_status=%s,response_encrypted=%s WHERE '
                     'owner_user_id=%s AND scope=%s AND key=%s',
 'services__run_public__1': 'SELECT pg_advisory_xact_lock(%s)',
 'services__run_public__2': 'SELECT * FROM public_operations WHERE scope=%s AND key_digest=%s',
 'services__run_public__3': 'INSERT INTO '
                            'public_operations(scope,key_digest,payload_hash,response_encrypted,http_status) '
                            'VALUES(%s,%s,%s,%s,%s)',
 'tasks__dispatch__1': "SELECT * FROM outbox WHERE topic='generation' AND sent_at IS NULL AND "
                       'available_at<=now() ORDER BY available_at FOR UPDATE SKIP LOCKED LIMIT 20',
 'tasks__dispatch__2': 'UPDATE outbox SET sent_at=now(),attempts=attempts+1 WHERE id=%s',
 'tasks__recover_tasks__1': "SELECT * FROM generation_tasks WHERE status='running' AND lease_until<now() FOR "
                            'UPDATE SKIP LOCKED LIMIT 100',
 'tasks__recover_tasks__2': 'UPDATE generation_tasks SET '
                            "status='queued',lease_token=NULL,lease_until=NULL,available_at=now(),updated_at=now() "
                            'WHERE id=%s',
 'tasks__recover_tasks__3': "INSERT INTO outbox(id,topic,entity_id,payload) VALUES(%s,'generation',%s,%s) ON "
                            'CONFLICT(topic,entity_id) DO UPDATE SET sent_at=NULL,available_at=now()',
 'tasks__run_replies__1': 'SELECT j.*,n.owner_user_id,u.business_timezone FROM reply_jobs j JOIN notes n ON '
                          "n.id=j.note_id JOIN users u ON u.id=n.owner_user_id WHERE j.status='queued' AND "
                          'j.available_at<=now() FOR UPDATE OF j SKIP LOCKED LIMIT 20',
 'tasks__run_replies__2': "SELECT body FROM reply_templates WHERE status='published' AND approved_by IS NOT "
                          'NULL ORDER BY version DESC LIMIT 1',
 'tasks__run_replies__3': 'INSERT INTO replies(id,note_id,body) VALUES(%s,%s,%s) ON CONFLICT(note_id) DO '
                          'NOTHING',
 'tasks__run_replies__4': "UPDATE reply_jobs SET status='succeeded' WHERE note_id=%s",
 'tasks__run_replies__5': 'UPDATE reply_jobs SET available_at=%s WHERE note_id=%s',
 'tasks__run_task__1': 'SELECT * FROM generation_tasks WHERE id=%s FOR UPDATE',
 'tasks__run_task__10': 'UPDATE generation_tasks SET '
                        "status=%s,error_code='PROCESSING_FAILED',lease_token=NULL,lease_until=NULL,available_at=%s,updated_at=now() "
                        'WHERE id=%s',
 'tasks__run_task__11': "INSERT INTO manual_task_queue(task_id,reason) VALUES(%s,'PROCESSING_FAILED') ON "
                        'CONFLICT DO NOTHING',
 'tasks__run_task__12': 'INSERT INTO outbox(id,topic,entity_id,payload,available_at) '
                        "VALUES(%s,'generation',%s,%s,%s) ON CONFLICT(topic,entity_id) DO UPDATE SET "
                        'sent_at=NULL,available_at=EXCLUDED.available_at',
 'tasks__run_task__2': 'UPDATE generation_tasks SET '
                       "status='running',attempts=attempts+1,lease_token=%s,lease_until=%s,updated_at=now() "
                       'WHERE id=%s',
 'tasks__run_task__3': "UPDATE generation_tasks SET status='failed',error_code='RETRY_EXHAUSTED' WHERE id=%s",
 'tasks__run_task__4': "INSERT INTO manual_task_queue(task_id,reason) VALUES(%s,'RETRY_EXHAUSTED') ON "
                       'CONFLICT DO NOTHING',
 'tasks__run_task__5': 'SELECT * FROM generation_tasks WHERE id=%s FOR UPDATE',
 'tasks__run_task__6': 'INSERT INTO task_outputs(task_id,object_key,sha256) VALUES(%s,%s,%s) ON '
                       'CONFLICT(task_id) DO NOTHING',
 'tasks__run_task__7': 'UPDATE memories SET result_key=%s,version=version+1 WHERE id=%s AND owner_user_id=%s '
                       'AND task_id=%s AND result_key IS NULL',
 'tasks__run_task__8': 'UPDATE generation_tasks SET '
                       "status='succeeded',result_key=%s,lease_token=NULL,lease_until=NULL,updated_at=now() "
                       'WHERE id=%s',
 'tasks__run_task__9': 'SELECT * FROM generation_tasks WHERE id=%s FOR UPDATE'}
