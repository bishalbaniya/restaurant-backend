-- Run against a fresh local demo database.
DO $$
DECLARE
 tenant bigint; site bigint; staff bigint; account bigint; room bigint; menu bigint; category bigint;
 username text; job text; dish record; j integer;
 company text := 'Kathmandu Kitchen';
BEGIN
 IF current_database() <> 'baresto_nepali_demo_test' OR EXISTS(SELECT FROM restaurants_restaurant) THEN
  RAISE EXCEPTION 'Expected an empty baresto_nepali_demo_test database';
 END IF;
  INSERT INTO restaurants_restaurant(name,created_at,updated_at,status,setup_complete,menu_qr_token,primary_color,default_language,supported_languages,address,cover,email,legal_name,pan,payment_qr,phone,description,vat,logo)
    VALUES(company,now(),now(),'ACTIVE',true,gen_random_uuid(),'#17634e','en','en','','','',company,'','','','','','') RETURNING id INTO tenant;
  INSERT INTO workspaces VALUES(tenant,lower(replace(company,' ','-')));
  INSERT INTO menus_menu(restaurant_id,name,is_draft,is_active,created_at,updated_at) VALUES(tenant,'Nepali Menu',false,true,now(),now()) RETURNING id INTO menu;

 FOR dish IN SELECT * FROM (VALUES
 ('Momo','Chicken momo',250,false,'kitchen'),
 ('Momo','Buff momo',240,false,'kitchen'),
 ('Momo','Veg momo',200,true,'kitchen'),
 ('Khaja','Chicken chow mein',230,false,'kitchen'),
 ('Khaja','Aloo sadeko',160,true,'kitchen'),
 ('Khaja','Buff choila',320,false,'kitchen'),
 ('Khaja','Vegetable samosa',100,true,'kitchen'),
 ('Meals','Chicken dal bhat tarkari',420,false,'kitchen'),
 ('Meals','Veg dal bhat tarkari',320,true,'kitchen'),
 ('Meals','Newari khaja set',480,false,'kitchen'),
 ('Meals','Thukpa',260,false,'kitchen'),
 ('Drinks','Masala chiya',70,true,'bar'),
 ('Drinks','Sweet lassi',150,true,'bar')
 ) AS dishes(group_name,name,price,vegetarian,station)
 LOOP
  SELECT id INTO category FROM menus_menucategory WHERE menu_id=menu AND name=dish.group_name;
  IF category IS NULL THEN
   INSERT INTO menus_menucategory(menu_id,name,is_active,sort_order,description,image)
    VALUES(menu,dish.group_name,true,0,'','') RETURNING id INTO category;
  END IF;
  INSERT INTO menus_menuitem(category_id,name,price,station,is_available,is_deleted,is_featured,is_vegetarian,is_vegan,is_frozen,sort_order,preparation_time,description,image,thumbnail,oil_type,origin_note_el,origin_note_en,created_at,updated_at)
    VALUES(category,dish.name,dish.price,dish.station,true,false,false,dish.vegetarian,false,false,0,10,'','','','','','',now(),now());
 END LOOP;
   INSERT INTO restaurants_branch(restaurant_id,name,is_active,timezone,tax_percent,address,phone,payment_qr,created_at,updated_at)
    VALUES(tenant,'Thamel',true,'Asia/Kathmandu',0,'','','',now(),now()) RETURNING id INTO site;
   INSERT INTO restaurants_floor(branch_id,name,archived,position,layout_image) VALUES(site,'Ground',false,0,'') RETURNING id INTO room;

 FOR j IN 1..8 LOOP
  INSERT INTO restaurants_table(floor_id,number,label,capacity,shape,plan_x,plan_y,plan_h,plan_w,qr_token,qr_code,status,archived)
   VALUES(room,j,'T'||j,CASE WHEN j<=4 THEN 2 ELSE 4 END,'rectangle',5+((j-1)%4)*24,8+((j-1)/4)*24,15,19,gen_random_uuid(),'','free',false);
 END LOOP;
   FOREACH job IN ARRAY ARRAY['admin','manager','kitchen','waiter','waiter2','cashier'] LOOP
    username := job;
    INSERT INTO auth_user(username,password,is_active,is_superuser,is_staff,first_name,last_name,email,date_joined)
      VALUES(tenant||'_'||username,current_setting('fixture.password'),true,false,false,'','','',now()) RETURNING id INTO account;
    INSERT INTO accounts_employeeprofile(user_id,restaurant_id,branch_id,role,must_change_password,auth_version,avatar,is_active_shift,created_at,updated_at)
      VALUES(account,tenant,CASE WHEN username='admin' THEN NULL ELSE site END,CASE WHEN job='waiter2' THEN 'waiter' ELSE job END,false,1,'',false,now(),now()) RETURNING id INTO staff;
    INSERT INTO staff_logins(employee_id,restaurant_id,username) VALUES(staff,tenant,username);
 END LOOP;
END $$;
