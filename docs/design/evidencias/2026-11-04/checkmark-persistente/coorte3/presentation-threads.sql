SELECT p.pid,t.tid,t.name,t.is_main_thread FROM thread t JOIN process p USING(upid) WHERE p.pid IN (7305,8426,9328,9840,10287,10674,11130,11746,12503,13355);
