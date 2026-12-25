-- Synthetic records only. Run once against a new isolated test database.
DO $$
DECLARE
 tenant bigint; site bigint; staff bigint; account bigint; room bigint; menu bigint;
 category bigint; item bigint; ticket bigint; invoice bigint;
 username text; job text; dish text; company text; price numeric(10,2); i integer; j integer;
BEGIN
 IF current_database() !~ '^baresto_[a-z0-9_]+_test$' OR EXISTS(SELECT FROM restaurants_restaurant) THEN
  RAISE EXCEPTION 'Expected empty baresto_*_test database';
 END IF;
 FOR i IN 1..3 LOOP
  company := (ARRAY['Restaurant Manager','Lakeside Grill','Himal Bakery'])[i];
  dish := (ARRAY['House tea','Grilled trout','Butter croissant'])[i];
  price := 20+i*100;
  INSERT INTO restaurants_restaurant(name,created_at,updated_at,status,setup_complete,menu_qr_token,primary_color,default_language,supported_languages,address,cover,email,legal_name,pan,payment_qr,phone,description,vat,logo)
    VALUES(company,now(),now(),'ACTIVE',true,gen_random_uuid(),'#17634e','en','en','','','',company,'','','','','','') RETURNING id INTO tenant;
  INSERT INTO workspaces VALUES(tenant,lower(replace(company,' ','-')));
  INSERT INTO menus_menu(restaurant_id,name,is_draft,is_active,created_at,updated_at) VALUES(tenant,'Specials',false,true,now(),now()) RETURNING id INTO menu;
  INSERT INTO menus_menucategory(menu_id,name,is_active,sort_order,description,image) VALUES(menu,'Today',true,0,'','') RETURNING id INTO category;
  INSERT INTO menus_menuitem(category_id,name,price,station,is_available,is_deleted,is_featured,is_vegetarian,is_vegan,is_frozen,sort_order,preparation_time,description,image,thumbnail,oil_type,origin_note_el,origin_note_en,created_at,updated_at)
    VALUES(category,dish,price,'kitchen',true,false,false,false,false,false,0,10,'','','','','','',now(),now()) RETURNING id INTO item;
  FOR j IN 1..2 LOOP
   INSERT INTO restaurants_branch(restaurant_id,name,is_active,timezone,tax_percent,address,phone,payment_qr,created_at,updated_at)
    VALUES(tenant,CASE WHEN j=1 THEN 'Main Street' ELSE 'Riverside' END,true,'Asia/Kathmandu',0,'','','',now(),now()) RETURNING id INTO site;
   INSERT INTO restaurants_floor(branch_id,name,archived,position,layout_image) VALUES(site,'Ground',false,0,'') RETURNING id INTO room;
   INSERT INTO restaurants_table(floor_id,number,label,capacity,shape,plan_h,plan_w,qr_token,qr_code,status,archived) VALUES(room,i*10+j,'T'||(i*10+j),4,'rectangle',12,16,gen_random_uuid(),'','free',false);
   FOREACH job IN ARRAY ARRAY['admin','manager','kitchen','waiter','cashier'] LOOP
    username := CASE WHEN j=1 THEN '' ELSE 'river_' END || job;
    INSERT INTO auth_user(username,password,is_active,is_superuser,is_staff,first_name,last_name,email,date_joined)
      VALUES(tenant||'_'||username,current_setting('fixture.password'),true,false,false,'','','',now()) RETURNING id INTO account;
    INSERT INTO accounts_employeeprofile(user_id,restaurant_id,branch_id,role,must_change_password,auth_version,avatar,is_active_shift,created_at,updated_at)
      VALUES(account,tenant,CASE WHEN username='admin' THEN NULL ELSE site END,job,false,1,'',false,now(),now()) RETURNING id INTO staff;
    INSERT INTO staff_logins(employee_id,restaurant_id,username) VALUES(staff,tenant,username);
    IF job IN ('waiter','cashier') THEN
     INSERT INTO orders_order(dispatch_branch_id,waiter_id,kind,status,notes,is_deleted,is_priority,created_at,updated_at,request_hash)
      VALUES(site,staff,'takeaway',CASE WHEN job='waiter' THEN 'preparing' ELSE 'paid' END,'',false,false,now(),now(),'') RETURNING id INTO ticket;
     INSERT INTO orders_orderitem(menu_item_id,order_id,item_name,quantity,unit_price,station,status,notes,is_deleted,created_at,updated_at,option_snapshot)
      VALUES(item,ticket,dish,1,price,'kitchen',CASE WHEN job='waiter' THEN 'preparing' ELSE 'served' END,'',false,now(),now(),'[]');
     IF job='cashier' THEN
      INSERT INTO orders_bill(order_id,receipt,subtotal,total,tax,discount,is_paid,paid_at,currency,payment_method,split_count,receipt_printed,created_at,updated_at)
       VALUES(ticket,jsonb_build_object('name',company,'dish',dish,'amount',price::text),price,price,0,0,true,now(),'NPR','cash',1,false,now(),now()) RETURNING id INTO invoice;
      UPDATE orders_order SET checkout_bill_id=invoice,closed_at=now() WHERE id=ticket;
      INSERT INTO payments_paymentrecord(bill_id,restaurant_id,cashier_id,amount,method,reference,request_id,created_at,updated_at)
       VALUES(invoice,tenant,staff,price,'cash','',gen_random_uuid(),now(),now());
     END IF;
    END IF;
   END LOOP;
  END LOOP;
 END LOOP;
END $$;
