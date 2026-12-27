CREATE TABLE dining_rooms (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 floor_id bigint NOT NULL REFERENCES restaurants_floor(id),
 name varchar(100) NOT NULL,
 UNIQUE (floor_id,id)
);
ALTER TABLE restaurants_table ADD COLUMN room_id bigint,
 ADD FOREIGN KEY (floor_id,room_id) REFERENCES dining_rooms(floor_id,id);
ALTER TABLE restaurants_restaurant ADD COLUMN logo_url text NOT NULL DEFAULT '',
 ADD COLUMN qr_url text NOT NULL DEFAULT '';
