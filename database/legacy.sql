
SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

CREATE FUNCTION public.baresto_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
        BEGIN
            RAISE EXCEPTION 'Finalized financial records cannot be modified';
        END;
        $$;

CREATE FUNCTION public.check_accounts_employeeprofile_scope() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
          BEGIN
            IF EXISTS (
        SELECT 1 FROM restaurants_branch
        WHERE id IN (NEW.branch_id, NEW.preferred_branch_id) AND restaurant_id <> NEW.restaurant_id
    ) THEN
              RAISE EXCEPTION 'Invalid restaurant or branch' USING ERRCODE='23514';
            END IF;
            RETURN NEW;
          END;
          $$;

CREATE FUNCTION public.check_menus_branchitem_scope() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
          BEGIN
            IF EXISTS (
        SELECT 1 FROM menus_menuitem i JOIN menus_menucategory c ON c.id=i.category_id
        JOIN menus_menu m ON m.id=c.menu_id JOIN restaurants_branch b ON b.id=NEW.branch_id
        WHERE i.id=NEW.item_id AND m.restaurant_id<>b.restaurant_id
    ) THEN
              RAISE EXCEPTION 'Invalid restaurant or branch' USING ERRCODE='23514';
            END IF;
            RETURN NEW;
          END;
          $$;

CREATE FUNCTION public.check_orders_orderitem_scope() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
          BEGIN
            IF EXISTS (
        SELECT 1 FROM menus_menuitem i JOIN menus_menucategory c ON c.id=i.category_id
        JOIN menus_menu m ON m.id=c.menu_id JOIN orders_order o ON o.id=NEW.order_id
        LEFT JOIN restaurants_tablesession s ON s.id=o.session_id
        LEFT JOIN restaurants_table t ON t.id=s.table_id LEFT JOIN restaurants_floor f ON f.id=t.floor_id
        JOIN restaurants_branch b ON b.id=COALESCE(f.branch_id,o.dispatch_branch_id)
        WHERE i.id=NEW.menu_item_id AND m.restaurant_id<>b.restaurant_id
    ) THEN
              RAISE EXCEPTION 'Invalid restaurant or branch' USING ERRCODE='23514';
            END IF;
            RETURN NEW;
          END;
          $$;

CREATE FUNCTION public.check_payments_paymentrecord_scope() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
          BEGIN
            IF EXISTS (
        SELECT 1 FROM orders_bill bill JOIN orders_order o ON o.id=bill.order_id
        LEFT JOIN restaurants_tablesession s ON s.id=o.session_id
        LEFT JOIN restaurants_table t ON t.id=s.table_id LEFT JOIN restaurants_floor f ON f.id=t.floor_id
        JOIN restaurants_branch b ON b.id=COALESCE(f.branch_id,o.dispatch_branch_id)
        LEFT JOIN accounts_employeeprofile p ON p.id=NEW.cashier_id
        LEFT JOIN accounts_shift sh ON sh.id=NEW.shift_id
        WHERE bill.id=NEW.bill_id AND (b.restaurant_id IS DISTINCT FROM NEW.restaurant_id
          OR p.restaurant_id<>b.restaurant_id OR p.branch_id<>b.id OR sh.branch_id<>b.id
          OR sh.employee_id<>NEW.cashier_id OR sh.closed_at IS NOT NULL)
    ) THEN
              RAISE EXCEPTION 'Invalid restaurant or branch' USING ERRCODE='23514';
            END IF;
            RETURN NEW;
          END;
          $$;

CREATE FUNCTION public.check_restaurants_recipe_scope() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
          BEGIN
            IF EXISTS (
        SELECT 1 FROM menus_menuitem i JOIN menus_menucategory c ON c.id=i.category_id
        JOIN menus_menu m ON m.id=c.menu_id JOIN restaurants_ingredient g ON g.id=NEW.ingredient_id
        JOIN restaurants_branch b ON b.id=g.branch_id
        WHERE i.id=NEW.item_id AND m.restaurant_id<>b.restaurant_id
    ) THEN
              RAISE EXCEPTION 'Invalid restaurant or branch' USING ERRCODE='23514';
            END IF;
            RETURN NEW;
          END;
          $$;

CREATE FUNCTION public.check_restaurants_table_scope() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
          BEGIN
            IF EXISTS (
        SELECT 1 FROM restaurants_floor f
        JOIN restaurants_branch b ON b.id=f.branch_id
        JOIN accounts_employeeprofile p ON p.id=NEW.assigned_to_id
        WHERE f.id=NEW.floor_id AND (p.restaurant_id<>b.restaurant_id OR p.branch_id<>b.id)
    ) THEN
              RAISE EXCEPTION 'Invalid restaurant or branch' USING ERRCODE='23514';
            END IF;
            RETURN NEW;
          END;
          $$;

CREATE FUNCTION public.guard_accounts_employeeprofile_ownership() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF OLD.restaurant_id IS DISTINCT FROM NEW.restaurant_id THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

CREATE FUNCTION public.guard_accounts_notice_acknowledged_assignment() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF EXISTS (
        SELECT 1 FROM accounts_notice n
        JOIN restaurants_branch b ON b.id = n.branch_id
        JOIN accounts_employeeprofile p ON p.id = NEW.employeeprofile_id
        WHERE n.id = NEW.notice_id AND (p.restaurant_id <> b.restaurant_id
            OR p.branch_id <> b.id OR p.role <> n.role)
    ) THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

CREATE FUNCTION public.guard_accounts_shift_assignment() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF EXISTS (
        SELECT 1 FROM restaurants_branch b
        JOIN accounts_employeeprofile p ON p.id = NEW.employee_id
        WHERE b.id = NEW.branch_id AND (p.restaurant_id <> b.restaurant_id OR p.branch_id <> b.id)
    ) THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

CREATE FUNCTION public.guard_menus_menu_ownership() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF OLD.restaurant_id IS DISTINCT FROM NEW.restaurant_id THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

CREATE FUNCTION public.guard_orders_order_assignment() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF EXISTS (
        SELECT 1 FROM restaurants_branch b
        LEFT JOIN accounts_employeeprofile p ON p.id = NEW.waiter_id
        LEFT JOIN orders_bill bill ON bill.id = NEW.checkout_bill_id
        LEFT JOIN orders_order paid ON paid.id = bill.order_id
        WHERE b.id = COALESCE(NEW.dispatch_branch_id, (
            SELECT f.branch_id FROM restaurants_tablesession s
            JOIN restaurants_table t ON t.id = s.table_id
            JOIN restaurants_floor f ON f.id = t.floor_id
            WHERE s.id = NEW.session_id
        )) AND (p.restaurant_id <> b.restaurant_id
            OR ((TG_OP = 'INSERT' OR OLD.waiter_id IS DISTINCT FROM NEW.waiter_id) AND p.branch_id <> b.id)
            OR (NEW.checkout_bill_id IS NOT NULL AND
                (paid.session_id IS DISTINCT FROM NEW.session_id OR
                 (NEW.session_id IS NULL AND paid.id IS DISTINCT FROM NEW.id))))
    ) THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

CREATE FUNCTION public.guard_orders_order_move() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF (SELECT f.branch_id FROM restaurants_tablesession s
        JOIN restaurants_table t ON t.id = s.table_id JOIN restaurants_floor f ON f.id = t.floor_id
        WHERE s.id =  OLD.session_id) IS DISTINCT FROM (SELECT f.branch_id FROM restaurants_tablesession s
        JOIN restaurants_table t ON t.id = s.table_id JOIN restaurants_floor f ON f.id = t.floor_id
        WHERE s.id =  NEW.session_id) THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

CREATE FUNCTION public.guard_orders_order_ownership() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF OLD.dispatch_branch_id IS DISTINCT FROM NEW.dispatch_branch_id THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

CREATE FUNCTION public.guard_restaurants_branch_ownership() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF OLD.restaurant_id IS DISTINCT FROM NEW.restaurant_id THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

CREATE FUNCTION public.guard_restaurants_floor_ownership() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF OLD.branch_id IS DISTINCT FROM NEW.branch_id THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

CREATE FUNCTION public.guard_restaurants_ingredient_ownership() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF OLD.branch_id IS DISTINCT FROM NEW.branch_id THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

CREATE FUNCTION public.guard_restaurants_movement_assignment() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF EXISTS (
        SELECT 1 FROM restaurants_ingredient i
        JOIN restaurants_branch b ON b.id = i.branch_id
        JOIN accounts_employeeprofile p ON p.id = NEW.actor_id
        LEFT JOIN orders_order o ON o.id = NEW.order_id
        LEFT JOIN restaurants_tablesession s ON s.id = o.session_id
        LEFT JOIN restaurants_table t ON t.id = s.table_id
        LEFT JOIN restaurants_floor f ON f.id = t.floor_id
        WHERE i.id = NEW.ingredient_id AND (p.restaurant_id <> b.restaurant_id OR p.branch_id <> b.id
           OR (NEW.order_id IS NOT NULL AND COALESCE(o.dispatch_branch_id, f.branch_id) IS DISTINCT FROM b.id))
    ) THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

CREATE FUNCTION public.guard_restaurants_table_move() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF (SELECT branch_id FROM restaurants_floor WHERE id =  OLD.floor_id) IS DISTINCT FROM (SELECT branch_id FROM restaurants_floor WHERE id =  NEW.floor_id) THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

CREATE FUNCTION public.guard_restaurants_tablesession_move() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
            BEGIN
                IF (SELECT f.branch_id FROM restaurants_table t
        JOIN restaurants_floor f ON f.id = t.floor_id WHERE t.id =  OLD.table_id) IS DISTINCT FROM (SELECT f.branch_id FROM restaurants_table t
        JOIN restaurants_floor f ON f.id = t.floor_id WHERE t.id =  NEW.table_id) THEN
                    RAISE EXCEPTION 'Invalid operational scope' USING ERRCODE='23514';
                END IF;
                RETURN NEW;
            END;
            $$;

SET default_tablespace = '';

SET default_table_access_method = heap;

CREATE TABLE public.accounts_device (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    label character varying(100) NOT NULL,
    revoked boolean NOT NULL,
    restaurant_id bigint NOT NULL
);

ALTER TABLE public.accounts_device ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.accounts_device_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.accounts_employeeprofile (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    role character varying(20) NOT NULL,
    avatar character varying(100) NOT NULL,
    is_active_shift boolean NOT NULL,
    branch_id bigint,
    restaurant_id bigint NOT NULL,
    user_id integer NOT NULL,
    auth_version integer NOT NULL,
    must_change_password boolean NOT NULL,
    preferred_branch_id bigint,
    CONSTRAINT accounts_employeeprofile_auth_version_check CHECK ((auth_version >= 0))
);

ALTER TABLE public.accounts_employeeprofile ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.accounts_employeeprofile_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.accounts_notice (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    role character varying(20) NOT NULL,
    event character varying(64) NOT NULL,
    message character varying(300) NOT NULL,
    key character varying(160) NOT NULL,
    branch_id bigint NOT NULL
);

CREATE TABLE public.accounts_notice_acknowledged (
    id bigint NOT NULL,
    notice_id bigint NOT NULL,
    employeeprofile_id bigint NOT NULL
);

ALTER TABLE public.accounts_notice_acknowledged ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.accounts_notice_acknowledged_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.accounts_notice ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.accounts_notice_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.accounts_shift (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    opening numeric(14,2) NOT NULL,
    counted numeric(14,2),
    closed_at timestamp with time zone,
    branch_id bigint NOT NULL,
    employee_id bigint NOT NULL
);

ALTER TABLE public.accounts_shift ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.accounts_shift_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.analytics_auditlog (
    id bigint NOT NULL,
    action character varying(100) NOT NULL,
    target_type character varying(100) NOT NULL,
    target_id integer NOT NULL,
    delta jsonb NOT NULL,
    "timestamp" timestamp with time zone NOT NULL,
    ip_address inet,
    actor_id integer,
    restaurant_id bigint,
    CONSTRAINT analytics_auditlog_target_id_check CHECK ((target_id >= 0))
);

ALTER TABLE public.analytics_auditlog ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.analytics_auditlog_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.auth_group (
    id integer NOT NULL,
    name character varying(150) NOT NULL
);

ALTER TABLE public.auth_group ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.auth_group_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.auth_group_permissions (
    id bigint NOT NULL,
    group_id integer NOT NULL,
    permission_id integer NOT NULL
);

ALTER TABLE public.auth_group_permissions ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.auth_group_permissions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.auth_permission (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    content_type_id integer NOT NULL,
    codename character varying(100) NOT NULL
);

ALTER TABLE public.auth_permission ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.auth_permission_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.auth_user (
    id integer NOT NULL,
    password character varying(128) NOT NULL,
    last_login timestamp with time zone,
    is_superuser boolean NOT NULL,
    username character varying(150) NOT NULL,
    first_name character varying(150) NOT NULL,
    last_name character varying(150) NOT NULL,
    email character varying(254) NOT NULL,
    is_staff boolean NOT NULL,
    is_active boolean NOT NULL,
    date_joined timestamp with time zone NOT NULL
);

CREATE TABLE public.auth_user_groups (
    id bigint NOT NULL,
    user_id integer NOT NULL,
    group_id integer NOT NULL
);

ALTER TABLE public.auth_user_groups ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.auth_user_groups_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.auth_user ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.auth_user_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.auth_user_user_permissions (
    id bigint NOT NULL,
    user_id integer NOT NULL,
    permission_id integer NOT NULL
);

ALTER TABLE public.auth_user_user_permissions ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.auth_user_user_permissions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.django_admin_log (
    id integer NOT NULL,
    action_time timestamp with time zone NOT NULL,
    object_id text,
    object_repr character varying(200) NOT NULL,
    action_flag smallint NOT NULL,
    change_message text NOT NULL,
    content_type_id integer,
    user_id integer NOT NULL,
    CONSTRAINT django_admin_log_action_flag_check CHECK ((action_flag >= 0))
);

ALTER TABLE public.django_admin_log ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.django_admin_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.django_content_type (
    id integer NOT NULL,
    app_label character varying(100) NOT NULL,
    model character varying(100) NOT NULL
);

ALTER TABLE public.django_content_type ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.django_content_type_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.django_migrations (
    id bigint NOT NULL,
    app character varying(255) NOT NULL,
    name character varying(255) NOT NULL,
    applied timestamp with time zone NOT NULL
);

ALTER TABLE public.django_migrations ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.django_migrations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.django_session (
    session_key character varying(40) NOT NULL,
    session_data text NOT NULL,
    expire_date timestamp with time zone NOT NULL
);

CREATE TABLE public.menus_allergen (
    id bigint NOT NULL,
    name character varying(100) NOT NULL,
    icon character varying(50) NOT NULL,
    name_el character varying(100),
    name_en character varying(100)
);

ALTER TABLE public.menus_allergen ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.menus_allergen_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.menus_availabilityschedule (
    id bigint NOT NULL,
    weekday integer NOT NULL,
    available_from time without time zone NOT NULL,
    available_until time without time zone NOT NULL,
    item_id bigint NOT NULL
);

ALTER TABLE public.menus_availabilityschedule ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.menus_availabilityschedule_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.menus_branchitem (
    id bigint NOT NULL,
    price numeric(10,2),
    available boolean NOT NULL,
    station character varying(20) NOT NULL,
    branch_id bigint NOT NULL,
    item_id bigint NOT NULL,
    CONSTRAINT branch_item_price CHECK ((price >= (0)::numeric))
);

ALTER TABLE public.menus_branchitem ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.menus_branchitem_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.menus_dietarytag (
    id bigint NOT NULL,
    name character varying(100) NOT NULL,
    color character varying(7) NOT NULL,
    icon character varying(50) NOT NULL
);

ALTER TABLE public.menus_dietarytag ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.menus_dietarytag_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.menus_menu (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    name character varying(200) NOT NULL,
    is_active boolean NOT NULL,
    is_draft boolean NOT NULL,
    published_at timestamp with time zone,
    restaurant_id bigint NOT NULL,
    name_el character varying(200),
    name_en character varying(200)
);

ALTER TABLE public.menus_menu ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.menus_menu_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.menus_menucategory (
    id bigint NOT NULL,
    name character varying(200) NOT NULL,
    description text NOT NULL,
    image character varying(100) NOT NULL,
    sort_order integer NOT NULL,
    is_active boolean NOT NULL,
    menu_id bigint NOT NULL,
    description_el text,
    description_en text,
    name_el character varying(200),
    name_en character varying(200),
    CONSTRAINT menus_menucategory_sort_order_check CHECK ((sort_order >= 0))
);

ALTER TABLE public.menus_menucategory ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.menus_menucategory_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.menus_menuitem (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    name character varying(200) NOT NULL,
    description text NOT NULL,
    image character varying(100) NOT NULL,
    price numeric(10,2) NOT NULL,
    happy_hour_price numeric(10,2),
    preparation_time integer NOT NULL,
    is_available boolean NOT NULL,
    is_featured boolean NOT NULL,
    is_deleted boolean NOT NULL,
    sort_order integer NOT NULL,
    archived_at timestamp with time zone,
    category_id bigint NOT NULL,
    calories integer,
    carbohydrates_g numeric(6,1),
    fat_g numeric(6,1),
    fiber_g numeric(6,1),
    is_vegan boolean NOT NULL,
    is_vegetarian boolean NOT NULL,
    protein_g numeric(6,1),
    salt_g numeric(6,2),
    description_el text,
    description_en text,
    name_el character varying(200),
    name_en character varying(200),
    is_frozen boolean NOT NULL,
    oil_type character varying(20) NOT NULL,
    origin_note_el character varying(255) NOT NULL,
    origin_note_en character varying(255) NOT NULL,
    station character varying(20) NOT NULL,
    thumbnail character varying(100) NOT NULL,
    CONSTRAINT menus_menuitem_calories_check CHECK ((calories >= 0)),
    CONSTRAINT menus_menuitem_preparation_time_check CHECK ((preparation_time >= 0)),
    CONSTRAINT menus_menuitem_sort_order_check CHECK ((sort_order >= 0))
);

CREATE TABLE public.menus_menuitem_allergens (
    id bigint NOT NULL,
    menuitem_id bigint NOT NULL,
    allergen_id bigint NOT NULL
);

ALTER TABLE public.menus_menuitem_allergens ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.menus_menuitem_allergens_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.menus_menuitem_dietary_tags (
    id bigint NOT NULL,
    menuitem_id bigint NOT NULL,
    dietarytag_id bigint NOT NULL
);

ALTER TABLE public.menus_menuitem_dietary_tags ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.menus_menuitem_dietary_tags_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.menus_menuitem ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.menus_menuitem_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.menus_modifiergroup (
    id bigint NOT NULL,
    name character varying(200) NOT NULL,
    is_required boolean NOT NULL,
    min_select integer NOT NULL,
    max_select integer NOT NULL,
    item_id bigint NOT NULL,
    name_el character varying(200),
    name_en character varying(200),
    CONSTRAINT menus_modifiergroup_max_select_check CHECK ((max_select >= 0)),
    CONSTRAINT menus_modifiergroup_min_select_check CHECK ((min_select >= 0))
);

ALTER TABLE public.menus_modifiergroup ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.menus_modifiergroup_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.menus_modifieroption (
    id bigint NOT NULL,
    name character varying(200) NOT NULL,
    price_delta numeric(10,2) NOT NULL,
    group_id bigint NOT NULL,
    name_el character varying(200),
    name_en character varying(200)
);

ALTER TABLE public.menus_modifieroption ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.menus_modifieroption_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.notifications_notification (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    title character varying(200) NOT NULL,
    message text NOT NULL,
    is_read boolean NOT NULL,
    payload jsonb NOT NULL,
    recipient_id bigint NOT NULL
);

ALTER TABLE public.notifications_notification ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.notifications_notification_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.orders_bill (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    subtotal numeric(10,2) NOT NULL,
    tax numeric(10,2) NOT NULL,
    discount numeric(10,2) NOT NULL,
    total numeric(10,2) NOT NULL,
    payment_method character varying(20) NOT NULL,
    split_count integer NOT NULL,
    is_paid boolean NOT NULL,
    paid_at timestamp with time zone,
    receipt_printed boolean NOT NULL,
    order_id bigint NOT NULL,
    currency character varying(3) NOT NULL,
    receipt jsonb NOT NULL,
    CONSTRAINT orders_bill_split_count_check CHECK ((split_count >= 0))
);

ALTER TABLE public.orders_bill ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.orders_bill_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.orders_order (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    status character varying(20) NOT NULL,
    notes text NOT NULL,
    is_priority boolean NOT NULL,
    is_deleted boolean NOT NULL,
    closed_at timestamp with time zone,
    archived_at timestamp with time zone,
    session_id bigint,
    waiter_id bigint,
    checkout_bill_id bigint,
    request_id uuid,
    dispatch_branch_id bigint,
    kind character varying(12) NOT NULL,
    request_hash character varying(64) NOT NULL,
    CONSTRAINT order_context CHECK ((((dispatch_branch_id IS NULL) AND ((kind)::text = 'dine_in'::text) AND (session_id IS NOT NULL)) OR ((dispatch_branch_id IS NOT NULL) AND ((kind)::text = ANY ((ARRAY['takeaway'::character varying, 'delivery'::character varying])::text[])) AND (session_id IS NULL))))
);

ALTER TABLE public.orders_order ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.orders_order_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.orders_orderitem (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    quantity integer NOT NULL,
    unit_price numeric(10,2) NOT NULL,
    station character varying(20) NOT NULL,
    notes text NOT NULL,
    status character varying(20) NOT NULL,
    is_deleted boolean NOT NULL,
    sent_at timestamp with time zone,
    ready_at timestamp with time zone,
    served_at timestamp with time zone,
    menu_item_id bigint NOT NULL,
    order_id bigint NOT NULL,
    item_name character varying(255) NOT NULL,
    option_snapshot jsonb,
    CONSTRAINT orders_orderitem_quantity_check CHECK ((quantity >= 0))
);

ALTER TABLE public.orders_orderitem ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.orders_orderitem_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.orders_orderitem_modifiers (
    id bigint NOT NULL,
    orderitem_id bigint NOT NULL,
    modifieroption_id bigint NOT NULL
);

ALTER TABLE public.orders_orderitem_modifiers ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.orders_orderitem_modifiers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.payments_paymentrecord (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    amount numeric(10,2) NOT NULL,
    method character varying(20) NOT NULL,
    reference character varying(100) NOT NULL,
    bill_id bigint NOT NULL,
    cashier_id bigint,
    request_id uuid,
    restaurant_id bigint,
    shift_id bigint
);

ALTER TABLE public.payments_paymentrecord ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.payments_paymentrecord_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.restaurants_branch (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    name character varying(200) NOT NULL,
    address text NOT NULL,
    phone character varying(30) NOT NULL,
    timezone character varying(50) NOT NULL,
    is_active boolean NOT NULL,
    restaurant_id bigint NOT NULL,
    payment_qr character varying(100) NOT NULL,
    tax_percent numeric(5,2) NOT NULL
);

ALTER TABLE public.restaurants_branch ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.restaurants_branch_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.restaurants_companylegalprofile (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    trade_name_el character varying(255) NOT NULL,
    trade_name_en character varying(255) NOT NULL,
    address_el text NOT NULL,
    address_en text NOT NULL,
    phone character varying(30) NOT NULL,
    gemi_number character varying(50) NOT NULL,
    consumer_payment_notice_el text NOT NULL,
    consumer_payment_notice_en text NOT NULL,
    complaint_sheets_notice_el text NOT NULL,
    complaint_sheets_notice_en text NOT NULL,
    prices_include_taxes_el text NOT NULL,
    prices_include_taxes_en text NOT NULL,
    service_charge_enabled boolean NOT NULL,
    service_charge_amount numeric(8,2),
    service_charge_note_el text NOT NULL,
    service_charge_note_en text NOT NULL,
    allergen_notice_el text NOT NULL,
    allergen_notice_en text NOT NULL,
    product_legend_el text NOT NULL,
    product_legend_en text NOT NULL,
    show_on_guest_menu boolean NOT NULL,
    restaurant_id bigint NOT NULL,
    logo character varying(100) NOT NULL
);

ALTER TABLE public.restaurants_companylegalprofile ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.restaurants_companylegalprofile_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.restaurants_floor (
    id bigint NOT NULL,
    name character varying(100) NOT NULL,
    layout_image character varying(100) NOT NULL,
    branch_id bigint NOT NULL,
    archived boolean NOT NULL,
    "position" integer NOT NULL,
    CONSTRAINT restaurants_floor_position_check CHECK (("position" >= 0))
);

ALTER TABLE public.restaurants_floor ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.restaurants_floor_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.restaurants_galleryimage (
    id bigint NOT NULL,
    image character varying(100) NOT NULL,
    restaurant_id bigint NOT NULL
);

ALTER TABLE public.restaurants_galleryimage ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.restaurants_galleryimage_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.restaurants_ingredient (
    id bigint NOT NULL,
    name character varying(100) NOT NULL,
    unit character varying(20) NOT NULL,
    stock numeric(14,3) NOT NULL,
    minimum numeric(14,3) NOT NULL,
    branch_id bigint NOT NULL,
    CONSTRAINT valid_stock CHECK (((minimum >= (0)::numeric) AND (stock >= (0)::numeric)))
);

ALTER TABLE public.restaurants_ingredient ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.restaurants_ingredient_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.restaurants_movement (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    quantity numeric(14,3) NOT NULL,
    reason character varying(20) NOT NULL,
    request_id uuid,
    actor_id bigint NOT NULL,
    ingredient_id bigint NOT NULL,
    order_id bigint
);

ALTER TABLE public.restaurants_movement ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.restaurants_movement_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.restaurants_openinghours (
    id bigint NOT NULL,
    weekday integer NOT NULL,
    opens_at time without time zone NOT NULL,
    closes_at time without time zone NOT NULL,
    is_closed boolean NOT NULL,
    branch_id bigint NOT NULL
);

ALTER TABLE public.restaurants_openinghours ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.restaurants_openinghours_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.restaurants_recipe (
    id bigint NOT NULL,
    quantity numeric(10,3) NOT NULL,
    ingredient_id bigint NOT NULL,
    item_id bigint NOT NULL,
    CONSTRAINT valid_recipe CHECK ((quantity > (0)::numeric))
);

ALTER TABLE public.restaurants_recipe ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.restaurants_recipe_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.restaurants_reservation (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    customer character varying(100) NOT NULL,
    phone character varying(30) NOT NULL,
    guests smallint NOT NULL,
    starts timestamp with time zone NOT NULL,
    ends timestamp with time zone NOT NULL,
    cancelled boolean NOT NULL,
    table_id bigint NOT NULL,
    CONSTRAINT restaurants_reservation_guests_check CHECK ((guests >= 0)),
    CONSTRAINT valid_booking CHECK (((ends > starts) AND (guests > 0)))
);

ALTER TABLE public.restaurants_reservation ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.restaurants_reservation_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.restaurants_restaurant (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    name character varying(200) NOT NULL,
    logo character varying(100) NOT NULL,
    primary_color character varying(7) NOT NULL,
    default_language character varying(10) NOT NULL,
    supported_languages character varying(100) NOT NULL,
    menu_qr_token uuid NOT NULL,
    address character varying(300) NOT NULL,
    cover character varying(100) NOT NULL,
    email character varying(254) NOT NULL,
    legal_name character varying(240) NOT NULL,
    pan character varying(40) NOT NULL,
    payment_qr character varying(100) NOT NULL,
    phone character varying(32) NOT NULL,
    setup_complete boolean NOT NULL,
    status character varying(10) NOT NULL,
    vat character varying(50) NOT NULL,
    description text NOT NULL,
    CONSTRAINT restaurant_status_valid CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACTIVE'::character varying, 'SUSPENDED'::character varying])::text[])))
);

ALTER TABLE public.restaurants_restaurant ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.restaurants_restaurant_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.restaurants_table (
    id bigint NOT NULL,
    number integer NOT NULL,
    label character varying(50) NOT NULL,
    capacity integer NOT NULL,
    qr_token uuid NOT NULL,
    qr_code character varying(100) NOT NULL,
    status character varying(20) NOT NULL,
    assigned_to_id bigint,
    floor_id bigint NOT NULL,
    plan_h double precision NOT NULL,
    plan_w double precision NOT NULL,
    plan_x double precision,
    plan_y double precision,
    archived boolean NOT NULL,
    shape character varying(12) NOT NULL,
    CONSTRAINT restaurants_table_capacity_check CHECK ((capacity >= 0)),
    CONSTRAINT restaurants_table_number_check CHECK ((number >= 0)),
    CONSTRAINT table_dimensions CHECK (((plan_h > (0.0)::double precision) AND (plan_h <= (100.0)::double precision) AND (plan_w > (0.0)::double precision) AND (plan_w <= (100.0)::double precision)))
);

ALTER TABLE public.restaurants_table ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.restaurants_table_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.restaurants_tablesession (
    id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    opened_at timestamp with time zone NOT NULL,
    closed_at timestamp with time zone,
    cover_count integer NOT NULL,
    is_active boolean NOT NULL,
    table_id bigint NOT NULL,
    checkout_requested_at timestamp with time zone,
    CONSTRAINT restaurants_tablesession_cover_count_check CHECK ((cover_count >= 0))
);

ALTER TABLE public.restaurants_tablesession ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.restaurants_tablesession_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.token_blacklist_blacklistedtoken (
    id bigint NOT NULL,
    blacklisted_at timestamp with time zone NOT NULL,
    token_id bigint NOT NULL
);

ALTER TABLE public.token_blacklist_blacklistedtoken ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.token_blacklist_blacklistedtoken_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.token_blacklist_outstandingtoken (
    id bigint NOT NULL,
    token text NOT NULL,
    created_at timestamp with time zone,
    expires_at timestamp with time zone NOT NULL,
    user_id integer,
    jti character varying(255) NOT NULL
);

ALTER TABLE public.token_blacklist_outstandingtoken ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.token_blacklist_outstandingtoken_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE ONLY public.accounts_device
    ADD CONSTRAINT accounts_device_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.accounts_employeeprofile
    ADD CONSTRAINT accounts_employeeprofile_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.accounts_employeeprofile
    ADD CONSTRAINT accounts_employeeprofile_user_id_key UNIQUE (user_id);

ALTER TABLE ONLY public.accounts_notice_acknowledged
    ADD CONSTRAINT accounts_notice_acknowle_notice_id_employeeprofil_a1affbce_uniq UNIQUE (notice_id, employeeprofile_id);

ALTER TABLE ONLY public.accounts_notice_acknowledged
    ADD CONSTRAINT accounts_notice_acknowledged_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.accounts_notice
    ADD CONSTRAINT accounts_notice_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.accounts_shift
    ADD CONSTRAINT accounts_shift_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.analytics_auditlog
    ADD CONSTRAINT analytics_auditlog_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.auth_group
    ADD CONSTRAINT auth_group_name_key UNIQUE (name);

ALTER TABLE ONLY public.auth_group_permissions
    ADD CONSTRAINT auth_group_permissions_group_id_permission_id_0cd325b0_uniq UNIQUE (group_id, permission_id);

ALTER TABLE ONLY public.auth_group_permissions
    ADD CONSTRAINT auth_group_permissions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.auth_group
    ADD CONSTRAINT auth_group_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.auth_permission
    ADD CONSTRAINT auth_permission_content_type_id_codename_01ab375a_uniq UNIQUE (content_type_id, codename);

ALTER TABLE ONLY public.auth_permission
    ADD CONSTRAINT auth_permission_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.auth_user_groups
    ADD CONSTRAINT auth_user_groups_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.auth_user_groups
    ADD CONSTRAINT auth_user_groups_user_id_group_id_94350c0c_uniq UNIQUE (user_id, group_id);

ALTER TABLE ONLY public.auth_user
    ADD CONSTRAINT auth_user_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.auth_user_user_permissions
    ADD CONSTRAINT auth_user_user_permissions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.auth_user_user_permissions
    ADD CONSTRAINT auth_user_user_permissions_user_id_permission_id_14a6b632_uniq UNIQUE (user_id, permission_id);

ALTER TABLE ONLY public.auth_user
    ADD CONSTRAINT auth_user_username_key UNIQUE (username);

ALTER TABLE ONLY public.restaurants_ingredient
    ADD CONSTRAINT branch_ingredient UNIQUE (branch_id, name);

ALTER TABLE ONLY public.menus_branchitem
    ADD CONSTRAINT branch_item UNIQUE (branch_id, item_id);

ALTER TABLE ONLY public.restaurants_movement
    ADD CONSTRAINT consume_once UNIQUE (ingredient_id, order_id);

ALTER TABLE ONLY public.django_admin_log
    ADD CONSTRAINT django_admin_log_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.django_content_type
    ADD CONSTRAINT django_content_type_app_label_model_76bd3d3b_uniq UNIQUE (app_label, model);

ALTER TABLE ONLY public.django_content_type
    ADD CONSTRAINT django_content_type_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.django_migrations
    ADD CONSTRAINT django_migrations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.django_session
    ADD CONSTRAINT django_session_pkey PRIMARY KEY (session_key);

ALTER TABLE ONLY public.menus_allergen
    ADD CONSTRAINT menus_allergen_name_el_key UNIQUE (name_el);

ALTER TABLE ONLY public.menus_allergen
    ADD CONSTRAINT menus_allergen_name_en_key UNIQUE (name_en);

ALTER TABLE ONLY public.menus_allergen
    ADD CONSTRAINT menus_allergen_name_key UNIQUE (name);

ALTER TABLE ONLY public.menus_allergen
    ADD CONSTRAINT menus_allergen_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.menus_availabilityschedule
    ADD CONSTRAINT menus_availabilityschedule_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.menus_branchitem
    ADD CONSTRAINT menus_branchitem_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.menus_dietarytag
    ADD CONSTRAINT menus_dietarytag_name_key UNIQUE (name);

ALTER TABLE ONLY public.menus_dietarytag
    ADD CONSTRAINT menus_dietarytag_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.menus_menu
    ADD CONSTRAINT menus_menu_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.menus_menucategory
    ADD CONSTRAINT menus_menucategory_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.menus_menuitem_allergens
    ADD CONSTRAINT menus_menuitem_allergens_menuitem_id_allergen_id_ff1c0ad1_uniq UNIQUE (menuitem_id, allergen_id);

ALTER TABLE ONLY public.menus_menuitem_allergens
    ADD CONSTRAINT menus_menuitem_allergens_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.menus_menuitem_dietary_tags
    ADD CONSTRAINT menus_menuitem_dietary_t_menuitem_id_dietarytag_i_13a72672_uniq UNIQUE (menuitem_id, dietarytag_id);

ALTER TABLE ONLY public.menus_menuitem_dietary_tags
    ADD CONSTRAINT menus_menuitem_dietary_tags_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.menus_menuitem
    ADD CONSTRAINT menus_menuitem_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.menus_modifiergroup
    ADD CONSTRAINT menus_modifiergroup_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.menus_modifieroption
    ADD CONSTRAINT menus_modifieroption_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_movement
    ADD CONSTRAINT movement_once UNIQUE (actor_id, request_id);

ALTER TABLE ONLY public.notifications_notification
    ADD CONSTRAINT notifications_notification_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.orders_order
    ADD CONSTRAINT order_request UNIQUE (waiter_id, request_id);

ALTER TABLE ONLY public.orders_bill
    ADD CONSTRAINT orders_bill_order_id_key UNIQUE (order_id);

ALTER TABLE ONLY public.orders_bill
    ADD CONSTRAINT orders_bill_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.orders_order
    ADD CONSTRAINT orders_order_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.orders_orderitem_modifiers
    ADD CONSTRAINT orders_orderitem_modifie_orderitem_id_modifieropt_bc0ee02e_uniq UNIQUE (orderitem_id, modifieroption_id);

ALTER TABLE ONLY public.orders_orderitem_modifiers
    ADD CONSTRAINT orders_orderitem_modifiers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.orders_orderitem
    ADD CONSTRAINT orders_orderitem_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payments_paymentrecord
    ADD CONSTRAINT payment_request UNIQUE (restaurant_id, request_id);

ALTER TABLE ONLY public.payments_paymentrecord
    ADD CONSTRAINT payments_paymentrecord_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_recipe
    ADD CONSTRAINT recipe_line UNIQUE (ingredient_id, item_id);

ALTER TABLE ONLY public.restaurants_branch
    ADD CONSTRAINT restaurants_branch_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_companylegalprofile
    ADD CONSTRAINT restaurants_companylegalprofile_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_companylegalprofile
    ADD CONSTRAINT restaurants_companylegalprofile_restaurant_id_key UNIQUE (restaurant_id);

ALTER TABLE ONLY public.restaurants_floor
    ADD CONSTRAINT restaurants_floor_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_galleryimage
    ADD CONSTRAINT restaurants_galleryimage_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_ingredient
    ADD CONSTRAINT restaurants_ingredient_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_movement
    ADD CONSTRAINT restaurants_movement_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_openinghours
    ADD CONSTRAINT restaurants_openinghours_branch_id_weekday_7e3a52a2_uniq UNIQUE (branch_id, weekday);

ALTER TABLE ONLY public.restaurants_openinghours
    ADD CONSTRAINT restaurants_openinghours_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_recipe
    ADD CONSTRAINT restaurants_recipe_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_reservation
    ADD CONSTRAINT restaurants_reservation_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_restaurant
    ADD CONSTRAINT restaurants_restaurant_menu_qr_token_07ea4684_uniq UNIQUE (menu_qr_token);

ALTER TABLE ONLY public.restaurants_restaurant
    ADD CONSTRAINT restaurants_restaurant_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_table
    ADD CONSTRAINT restaurants_table_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurants_table
    ADD CONSTRAINT restaurants_table_qr_token_key UNIQUE (qr_token);

ALTER TABLE ONLY public.restaurants_tablesession
    ADD CONSTRAINT restaurants_tablesession_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.token_blacklist_blacklistedtoken
    ADD CONSTRAINT token_blacklist_blacklistedtoken_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.token_blacklist_blacklistedtoken
    ADD CONSTRAINT token_blacklist_blacklistedtoken_token_id_key UNIQUE (token_id);

ALTER TABLE ONLY public.token_blacklist_outstandingtoken
    ADD CONSTRAINT token_blacklist_outstandingtoken_jti_hex_d9bdf6f7_uniq UNIQUE (jti);

ALTER TABLE ONLY public.token_blacklist_outstandingtoken
    ADD CONSTRAINT token_blacklist_outstandingtoken_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.accounts_notice
    ADD CONSTRAINT unique_notice UNIQUE (branch_id, role, key);

CREATE INDEX accounts_device_restaurant_id_beff5161 ON public.accounts_device USING btree (restaurant_id);

CREATE INDEX accounts_employeeprofile_branch_id_554004b8 ON public.accounts_employeeprofile USING btree (branch_id);

CREATE INDEX accounts_employeeprofile_preferred_branch_id_e8c4f284 ON public.accounts_employeeprofile USING btree (preferred_branch_id);

CREATE INDEX accounts_employeeprofile_restaurant_id_d72c4186 ON public.accounts_employeeprofile USING btree (restaurant_id);

CREATE INDEX accounts_no_branch__ad7cd2_idx ON public.accounts_notice USING btree (branch_id, role, id DESC);

CREATE INDEX accounts_notice_acknowledged_employeeprofile_id_4d9a3f12 ON public.accounts_notice_acknowledged USING btree (employeeprofile_id);

CREATE INDEX accounts_notice_acknowledged_notice_id_420265fb ON public.accounts_notice_acknowledged USING btree (notice_id);

CREATE INDEX accounts_notice_branch_id_030ef67e ON public.accounts_notice USING btree (branch_id);

CREATE INDEX accounts_sh_branch__2fa8cc_idx ON public.accounts_shift USING btree (branch_id, created_at DESC);

CREATE INDEX accounts_shift_branch_id_6cb543a3 ON public.accounts_shift USING btree (branch_id);

CREATE INDEX accounts_shift_employee_id_cd361e49 ON public.accounts_shift USING btree (employee_id);

CREATE INDEX analytics_auditlog_actor_id_c9e6749f ON public.analytics_auditlog USING btree (actor_id);

CREATE INDEX analytics_auditlog_restaurant_id_92dbcd09 ON public.analytics_auditlog USING btree (restaurant_id);

CREATE INDEX auth_group_name_a6ea08ec_like ON public.auth_group USING btree (name varchar_pattern_ops);

CREATE INDEX auth_group_permissions_group_id_b120cbf9 ON public.auth_group_permissions USING btree (group_id);

CREATE INDEX auth_group_permissions_permission_id_84c5c92e ON public.auth_group_permissions USING btree (permission_id);

CREATE INDEX auth_permission_content_type_id_2f476e4b ON public.auth_permission USING btree (content_type_id);

CREATE INDEX auth_user_groups_group_id_97559544 ON public.auth_user_groups USING btree (group_id);

CREATE INDEX auth_user_groups_user_id_6a12ed8b ON public.auth_user_groups USING btree (user_id);

CREATE INDEX auth_user_user_permissions_permission_id_1fbb5f2c ON public.auth_user_user_permissions USING btree (permission_id);

CREATE INDEX auth_user_user_permissions_user_id_a95ead1b ON public.auth_user_user_permissions USING btree (user_id);

CREATE INDEX auth_user_username_6821ab7c_like ON public.auth_user USING btree (username varchar_pattern_ops);

CREATE INDEX django_admin_log_content_type_id_c4bce8eb ON public.django_admin_log USING btree (content_type_id);

CREATE INDEX django_admin_log_user_id_c564eba6 ON public.django_admin_log USING btree (user_id);

CREATE INDEX django_session_expire_date_a5c62663 ON public.django_session USING btree (expire_date);

CREATE INDEX django_session_session_key_c0390e0f_like ON public.django_session USING btree (session_key varchar_pattern_ops);

CREATE UNIQUE INDEX live_table_number ON public.restaurants_table USING btree (floor_id, number) WHERE (NOT archived);

CREATE INDEX menus_allergen_name_c98b2651_like ON public.menus_allergen USING btree (name varchar_pattern_ops);

CREATE INDEX menus_allergen_name_el_5b32fdde_like ON public.menus_allergen USING btree (name_el varchar_pattern_ops);

CREATE INDEX menus_allergen_name_en_4672bb2b_like ON public.menus_allergen USING btree (name_en varchar_pattern_ops);

CREATE INDEX menus_availabilityschedule_item_id_ba6f4bfb ON public.menus_availabilityschedule USING btree (item_id);

CREATE INDEX menus_branchitem_branch_id_8294c9b2 ON public.menus_branchitem USING btree (branch_id);

CREATE INDEX menus_branchitem_item_id_14bb5919 ON public.menus_branchitem USING btree (item_id);

CREATE INDEX menus_dietarytag_name_8fb10bc1_like ON public.menus_dietarytag USING btree (name varchar_pattern_ops);

CREATE INDEX menus_menu_restaurant_id_fae48d76 ON public.menus_menu USING btree (restaurant_id);

CREATE INDEX menus_menucategory_menu_id_f27f9640 ON public.menus_menucategory USING btree (menu_id);

CREATE INDEX menus_menuitem_allergens_allergen_id_b5a0e9ff ON public.menus_menuitem_allergens USING btree (allergen_id);

CREATE INDEX menus_menuitem_allergens_menuitem_id_ed32c6e4 ON public.menus_menuitem_allergens USING btree (menuitem_id);

CREATE INDEX menus_menuitem_category_id_6afa88ab ON public.menus_menuitem USING btree (category_id);

CREATE INDEX menus_menuitem_dietary_tags_dietarytag_id_a4ca6fe5 ON public.menus_menuitem_dietary_tags USING btree (dietarytag_id);

CREATE INDEX menus_menuitem_dietary_tags_menuitem_id_f87cea75 ON public.menus_menuitem_dietary_tags USING btree (menuitem_id);

CREATE INDEX menus_modifiergroup_item_id_a609161f ON public.menus_modifiergroup USING btree (item_id);

CREATE INDEX menus_modifieroption_group_id_c70ad78f ON public.menus_modifieroption USING btree (group_id);

CREATE INDEX notifications_notification_recipient_id_d055f3f0 ON public.notifications_notification USING btree (recipient_id);

CREATE UNIQUE INDEX one_live_session ON public.restaurants_tablesession USING btree (table_id) WHERE is_active;

CREATE UNIQUE INDEX one_open_shift ON public.accounts_shift USING btree (employee_id) WHERE (closed_at IS NULL);

CREATE INDEX orders_bill_is_paid_768ace_idx ON public.orders_bill USING btree (is_paid, paid_at);

CREATE INDEX orders_orde_session_47e6d8_idx ON public.orders_order USING btree (session_id, status, created_at);

CREATE INDEX orders_order_checkout_bill_id_88fbdd2f ON public.orders_order USING btree (checkout_bill_id);

CREATE INDEX orders_order_dispatch_branch_id_43a80e3c ON public.orders_order USING btree (dispatch_branch_id);

CREATE INDEX orders_order_session_id_f018568b ON public.orders_order USING btree (session_id);

CREATE INDEX orders_order_waiter_id_8ac3e5c7 ON public.orders_order USING btree (waiter_id);

CREATE INDEX orders_orderitem_menu_item_id_72e84539 ON public.orders_orderitem USING btree (menu_item_id);

CREATE INDEX orders_orderitem_modifiers_modifieroption_id_ede9c967 ON public.orders_orderitem_modifiers USING btree (modifieroption_id);

CREATE INDEX orders_orderitem_modifiers_orderitem_id_5a72d109 ON public.orders_orderitem_modifiers USING btree (orderitem_id);

CREATE INDEX orders_orderitem_order_id_fe61a34d ON public.orders_orderitem USING btree (order_id);

CREATE UNIQUE INDEX payment_reference ON public.payments_paymentrecord USING btree (restaurant_id, reference) WHERE (NOT ((reference)::text = ''::text));

CREATE INDEX payments_paymentrecord_bill_id_d8f60cb6 ON public.payments_paymentrecord USING btree (bill_id);

CREATE INDEX payments_paymentrecord_cashier_id_8f0ca1f4 ON public.payments_paymentrecord USING btree (cashier_id);

CREATE INDEX payments_paymentrecord_restaurant_id_bf588580 ON public.payments_paymentrecord USING btree (restaurant_id);

CREATE INDEX payments_paymentrecord_shift_id_814aa520 ON public.payments_paymentrecord USING btree (shift_id);

CREATE INDEX restaurants_branch_restaurant_id_b086c6cd ON public.restaurants_branch USING btree (restaurant_id);

CREATE INDEX restaurants_floor_branch_id_2b5e2e2f ON public.restaurants_floor USING btree (branch_id);

CREATE INDEX restaurants_galleryimage_restaurant_id_2faaec5f ON public.restaurants_galleryimage USING btree (restaurant_id);

CREATE INDEX restaurants_ingredi_05b1a5_idx ON public.restaurants_movement USING btree (ingredient_id, created_at);

CREATE INDEX restaurants_ingredient_branch_id_fdab7bff ON public.restaurants_ingredient USING btree (branch_id);

CREATE INDEX restaurants_movement_actor_id_9c4f04a7 ON public.restaurants_movement USING btree (actor_id);

CREATE INDEX restaurants_movement_ingredient_id_64000b12 ON public.restaurants_movement USING btree (ingredient_id);

CREATE INDEX restaurants_movement_order_id_ec30fa3c ON public.restaurants_movement USING btree (order_id);

CREATE INDEX restaurants_openinghours_branch_id_1cdbd7c8 ON public.restaurants_openinghours USING btree (branch_id);

CREATE INDEX restaurants_recipe_ingredient_id_82189216 ON public.restaurants_recipe USING btree (ingredient_id);

CREATE INDEX restaurants_recipe_item_id_23ec26f6 ON public.restaurants_recipe USING btree (item_id);

CREATE INDEX restaurants_reservation_table_id_2ac0dd3f ON public.restaurants_reservation USING btree (table_id);

CREATE INDEX restaurants_table_assigned_to_id_def6652f ON public.restaurants_table USING btree (assigned_to_id);

CREATE INDEX restaurants_table_floor_id_c374a007 ON public.restaurants_table USING btree (floor_id);

CREATE INDEX restaurants_table_i_70e6cc_idx ON public.restaurants_reservation USING btree (table_id, starts, ends);

CREATE INDEX restaurants_tablesession_table_id_b5411e57 ON public.restaurants_tablesession USING btree (table_id);

CREATE INDEX token_blacklist_outstandingtoken_jti_hex_d9bdf6f7_like ON public.token_blacklist_outstandingtoken USING btree (jti varchar_pattern_ops);

CREATE INDEX token_blacklist_outstandingtoken_user_id_83bc629a ON public.token_blacklist_outstandingtoken USING btree (user_id);

CREATE TRIGGER bill_immutable BEFORE DELETE OR UPDATE ON public.orders_bill FOR EACH ROW WHEN (old.is_paid) EXECUTE FUNCTION public.baresto_immutable();

CREATE TRIGGER guard_assignment BEFORE INSERT OR UPDATE OF notice_id, employeeprofile_id ON public.accounts_notice_acknowledged FOR EACH ROW EXECUTE FUNCTION public.guard_accounts_notice_acknowledged_assignment();

CREATE TRIGGER guard_assignment BEFORE INSERT OR UPDATE OF employee_id, branch_id ON public.accounts_shift FOR EACH ROW EXECUTE FUNCTION public.guard_accounts_shift_assignment();

CREATE TRIGGER guard_assignment BEFORE INSERT OR UPDATE OF waiter_id, session_id, dispatch_branch_id, checkout_bill_id ON public.orders_order FOR EACH ROW EXECUTE FUNCTION public.guard_orders_order_assignment();

CREATE TRIGGER guard_assignment BEFORE INSERT OR UPDATE OF actor_id, ingredient_id, order_id ON public.restaurants_movement FOR EACH ROW EXECUTE FUNCTION public.guard_restaurants_movement_assignment();

CREATE TRIGGER guard_move BEFORE UPDATE OF session_id ON public.orders_order FOR EACH ROW EXECUTE FUNCTION public.guard_orders_order_move();

CREATE TRIGGER guard_move BEFORE UPDATE OF floor_id ON public.restaurants_table FOR EACH ROW EXECUTE FUNCTION public.guard_restaurants_table_move();

CREATE TRIGGER guard_move BEFORE UPDATE OF table_id ON public.restaurants_tablesession FOR EACH ROW EXECUTE FUNCTION public.guard_restaurants_tablesession_move();

CREATE TRIGGER guard_ownership BEFORE UPDATE OF restaurant_id ON public.accounts_employeeprofile FOR EACH ROW EXECUTE FUNCTION public.guard_accounts_employeeprofile_ownership();

CREATE TRIGGER guard_ownership BEFORE UPDATE OF restaurant_id ON public.menus_menu FOR EACH ROW EXECUTE FUNCTION public.guard_menus_menu_ownership();

CREATE TRIGGER guard_ownership BEFORE UPDATE OF dispatch_branch_id ON public.orders_order FOR EACH ROW EXECUTE FUNCTION public.guard_orders_order_ownership();

CREATE TRIGGER guard_ownership BEFORE UPDATE OF restaurant_id ON public.restaurants_branch FOR EACH ROW EXECUTE FUNCTION public.guard_restaurants_branch_ownership();

CREATE TRIGGER guard_ownership BEFORE UPDATE OF branch_id ON public.restaurants_floor FOR EACH ROW EXECUTE FUNCTION public.guard_restaurants_floor_ownership();

CREATE TRIGGER guard_ownership BEFORE UPDATE OF branch_id ON public.restaurants_ingredient FOR EACH ROW EXECUTE FUNCTION public.guard_restaurants_ingredient_ownership();

CREATE TRIGGER payment_immutable BEFORE DELETE OR UPDATE ON public.payments_paymentrecord FOR EACH ROW EXECUTE FUNCTION public.baresto_immutable();

CREATE TRIGGER scope_guard BEFORE INSERT OR UPDATE ON public.accounts_employeeprofile FOR EACH ROW EXECUTE FUNCTION public.check_accounts_employeeprofile_scope();

CREATE TRIGGER scope_guard BEFORE INSERT OR UPDATE ON public.menus_branchitem FOR EACH ROW EXECUTE FUNCTION public.check_menus_branchitem_scope();

CREATE TRIGGER scope_guard BEFORE INSERT OR UPDATE ON public.orders_orderitem FOR EACH ROW EXECUTE FUNCTION public.check_orders_orderitem_scope();

CREATE TRIGGER scope_guard BEFORE INSERT OR UPDATE ON public.payments_paymentrecord FOR EACH ROW EXECUTE FUNCTION public.check_payments_paymentrecord_scope();

CREATE TRIGGER scope_guard BEFORE INSERT OR UPDATE ON public.restaurants_recipe FOR EACH ROW EXECUTE FUNCTION public.check_restaurants_recipe_scope();

CREATE TRIGGER scope_guard BEFORE INSERT OR UPDATE ON public.restaurants_table FOR EACH ROW EXECUTE FUNCTION public.check_restaurants_table_scope();

ALTER TABLE ONLY public.accounts_device
    ADD CONSTRAINT accounts_device_restaurant_id_beff5161_fk_restauran FOREIGN KEY (restaurant_id) REFERENCES public.restaurants_restaurant(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.accounts_employeeprofile
    ADD CONSTRAINT accounts_employeepro_branch_id_554004b8_fk_restauran FOREIGN KEY (branch_id) REFERENCES public.restaurants_branch(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.accounts_employeeprofile
    ADD CONSTRAINT accounts_employeepro_preferred_branch_id_e8c4f284_fk_restauran FOREIGN KEY (preferred_branch_id) REFERENCES public.restaurants_branch(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.accounts_employeeprofile
    ADD CONSTRAINT accounts_employeepro_restaurant_id_d72c4186_fk_restauran FOREIGN KEY (restaurant_id) REFERENCES public.restaurants_restaurant(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.accounts_employeeprofile
    ADD CONSTRAINT accounts_employeeprofile_user_id_c9163851_fk_auth_user_id FOREIGN KEY (user_id) REFERENCES public.auth_user(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.accounts_notice_acknowledged
    ADD CONSTRAINT accounts_notice_ackn_employeeprofile_id_4d9a3f12_fk_accounts_ FOREIGN KEY (employeeprofile_id) REFERENCES public.accounts_employeeprofile(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.accounts_notice_acknowledged
    ADD CONSTRAINT accounts_notice_ackn_notice_id_420265fb_fk_accounts_ FOREIGN KEY (notice_id) REFERENCES public.accounts_notice(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.accounts_notice
    ADD CONSTRAINT accounts_notice_branch_id_030ef67e_fk_restaurants_branch_id FOREIGN KEY (branch_id) REFERENCES public.restaurants_branch(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.accounts_shift
    ADD CONSTRAINT accounts_shift_branch_id_6cb543a3_fk_restaurants_branch_id FOREIGN KEY (branch_id) REFERENCES public.restaurants_branch(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.accounts_shift
    ADD CONSTRAINT accounts_shift_employee_id_cd361e49_fk_accounts_ FOREIGN KEY (employee_id) REFERENCES public.accounts_employeeprofile(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.analytics_auditlog
    ADD CONSTRAINT analytics_auditlog_actor_id_c9e6749f_fk_auth_user_id FOREIGN KEY (actor_id) REFERENCES public.auth_user(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.analytics_auditlog
    ADD CONSTRAINT analytics_auditlog_restaurant_id_92dbcd09_fk_restauran FOREIGN KEY (restaurant_id) REFERENCES public.restaurants_restaurant(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.auth_group_permissions
    ADD CONSTRAINT auth_group_permissio_permission_id_84c5c92e_fk_auth_perm FOREIGN KEY (permission_id) REFERENCES public.auth_permission(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.auth_group_permissions
    ADD CONSTRAINT auth_group_permissions_group_id_b120cbf9_fk_auth_group_id FOREIGN KEY (group_id) REFERENCES public.auth_group(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.auth_permission
    ADD CONSTRAINT auth_permission_content_type_id_2f476e4b_fk_django_co FOREIGN KEY (content_type_id) REFERENCES public.django_content_type(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.auth_user_groups
    ADD CONSTRAINT auth_user_groups_group_id_97559544_fk_auth_group_id FOREIGN KEY (group_id) REFERENCES public.auth_group(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.auth_user_groups
    ADD CONSTRAINT auth_user_groups_user_id_6a12ed8b_fk_auth_user_id FOREIGN KEY (user_id) REFERENCES public.auth_user(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.auth_user_user_permissions
    ADD CONSTRAINT auth_user_user_permi_permission_id_1fbb5f2c_fk_auth_perm FOREIGN KEY (permission_id) REFERENCES public.auth_permission(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.auth_user_user_permissions
    ADD CONSTRAINT auth_user_user_permissions_user_id_a95ead1b_fk_auth_user_id FOREIGN KEY (user_id) REFERENCES public.auth_user(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.django_admin_log
    ADD CONSTRAINT django_admin_log_content_type_id_c4bce8eb_fk_django_co FOREIGN KEY (content_type_id) REFERENCES public.django_content_type(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.django_admin_log
    ADD CONSTRAINT django_admin_log_user_id_c564eba6_fk_auth_user_id FOREIGN KEY (user_id) REFERENCES public.auth_user(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.menus_availabilityschedule
    ADD CONSTRAINT menus_availabilitysc_item_id_ba6f4bfb_fk_menus_men FOREIGN KEY (item_id) REFERENCES public.menus_menuitem(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.menus_branchitem
    ADD CONSTRAINT menus_branchitem_branch_id_8294c9b2_fk_restaurants_branch_id FOREIGN KEY (branch_id) REFERENCES public.restaurants_branch(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.menus_branchitem
    ADD CONSTRAINT menus_branchitem_item_id_14bb5919_fk_menus_menuitem_id FOREIGN KEY (item_id) REFERENCES public.menus_menuitem(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.menus_menu
    ADD CONSTRAINT menus_menu_restaurant_id_fae48d76_fk_restaurants_restaurant_id FOREIGN KEY (restaurant_id) REFERENCES public.restaurants_restaurant(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.menus_menucategory
    ADD CONSTRAINT menus_menucategory_menu_id_f27f9640_fk_menus_menu_id FOREIGN KEY (menu_id) REFERENCES public.menus_menu(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.menus_menuitem_allergens
    ADD CONSTRAINT menus_menuitem_aller_allergen_id_b5a0e9ff_fk_menus_all FOREIGN KEY (allergen_id) REFERENCES public.menus_allergen(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.menus_menuitem_allergens
    ADD CONSTRAINT menus_menuitem_aller_menuitem_id_ed32c6e4_fk_menus_men FOREIGN KEY (menuitem_id) REFERENCES public.menus_menuitem(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.menus_menuitem
    ADD CONSTRAINT menus_menuitem_category_id_6afa88ab_fk_menus_menucategory_id FOREIGN KEY (category_id) REFERENCES public.menus_menucategory(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.menus_menuitem_dietary_tags
    ADD CONSTRAINT menus_menuitem_dieta_dietarytag_id_a4ca6fe5_fk_menus_die FOREIGN KEY (dietarytag_id) REFERENCES public.menus_dietarytag(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.menus_menuitem_dietary_tags
    ADD CONSTRAINT menus_menuitem_dieta_menuitem_id_f87cea75_fk_menus_men FOREIGN KEY (menuitem_id) REFERENCES public.menus_menuitem(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.menus_modifiergroup
    ADD CONSTRAINT menus_modifiergroup_item_id_a609161f_fk_menus_menuitem_id FOREIGN KEY (item_id) REFERENCES public.menus_menuitem(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.menus_modifieroption
    ADD CONSTRAINT menus_modifieroption_group_id_c70ad78f_fk_menus_mod FOREIGN KEY (group_id) REFERENCES public.menus_modifiergroup(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.notifications_notification
    ADD CONSTRAINT notifications_notifi_recipient_id_d055f3f0_fk_accounts_ FOREIGN KEY (recipient_id) REFERENCES public.accounts_employeeprofile(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.orders_bill
    ADD CONSTRAINT orders_bill_order_id_a4dbab4f_fk_orders_order_id FOREIGN KEY (order_id) REFERENCES public.orders_order(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.orders_order
    ADD CONSTRAINT orders_order_checkout_bill_id_88fbdd2f_fk_orders_bill_id FOREIGN KEY (checkout_bill_id) REFERENCES public.orders_bill(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.orders_order
    ADD CONSTRAINT orders_order_dispatch_branch_id_43a80e3c_fk_restauran FOREIGN KEY (dispatch_branch_id) REFERENCES public.restaurants_branch(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.orders_order
    ADD CONSTRAINT orders_order_session_id_f018568b_fk_restaurants_tablesession_id FOREIGN KEY (session_id) REFERENCES public.restaurants_tablesession(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.orders_order
    ADD CONSTRAINT orders_order_waiter_id_8ac3e5c7_fk_accounts_employeeprofile_id FOREIGN KEY (waiter_id) REFERENCES public.accounts_employeeprofile(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.orders_orderitem
    ADD CONSTRAINT orders_orderitem_menu_item_id_72e84539_fk_menus_menuitem_id FOREIGN KEY (menu_item_id) REFERENCES public.menus_menuitem(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.orders_orderitem_modifiers
    ADD CONSTRAINT orders_orderitem_mod_modifieroption_id_ede9c967_fk_menus_mod FOREIGN KEY (modifieroption_id) REFERENCES public.menus_modifieroption(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.orders_orderitem_modifiers
    ADD CONSTRAINT orders_orderitem_mod_orderitem_id_5a72d109_fk_orders_or FOREIGN KEY (orderitem_id) REFERENCES public.orders_orderitem(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.orders_orderitem
    ADD CONSTRAINT orders_orderitem_order_id_fe61a34d_fk_orders_order_id FOREIGN KEY (order_id) REFERENCES public.orders_order(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.payments_paymentrecord
    ADD CONSTRAINT payments_paymentreco_cashier_id_8f0ca1f4_fk_accounts_ FOREIGN KEY (cashier_id) REFERENCES public.accounts_employeeprofile(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.payments_paymentrecord
    ADD CONSTRAINT payments_paymentreco_restaurant_id_bf588580_fk_restauran FOREIGN KEY (restaurant_id) REFERENCES public.restaurants_restaurant(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.payments_paymentrecord
    ADD CONSTRAINT payments_paymentrecord_bill_id_d8f60cb6_fk_orders_bill_id FOREIGN KEY (bill_id) REFERENCES public.orders_bill(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.payments_paymentrecord
    ADD CONSTRAINT payments_paymentrecord_shift_id_814aa520_fk_accounts_shift_id FOREIGN KEY (shift_id) REFERENCES public.accounts_shift(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_branch
    ADD CONSTRAINT restaurants_branch_restaurant_id_b086c6cd_fk_restauran FOREIGN KEY (restaurant_id) REFERENCES public.restaurants_restaurant(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_companylegalprofile
    ADD CONSTRAINT restaurants_companyl_restaurant_id_96d5732b_fk_restauran FOREIGN KEY (restaurant_id) REFERENCES public.restaurants_restaurant(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_floor
    ADD CONSTRAINT restaurants_floor_branch_id_2b5e2e2f_fk_restaurants_branch_id FOREIGN KEY (branch_id) REFERENCES public.restaurants_branch(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_galleryimage
    ADD CONSTRAINT restaurants_galleryi_restaurant_id_2faaec5f_fk_restauran FOREIGN KEY (restaurant_id) REFERENCES public.restaurants_restaurant(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_ingredient
    ADD CONSTRAINT restaurants_ingredie_branch_id_fdab7bff_fk_restauran FOREIGN KEY (branch_id) REFERENCES public.restaurants_branch(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_movement
    ADD CONSTRAINT restaurants_movement_actor_id_9c4f04a7_fk_accounts_ FOREIGN KEY (actor_id) REFERENCES public.accounts_employeeprofile(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_movement
    ADD CONSTRAINT restaurants_movement_ingredient_id_64000b12_fk_restauran FOREIGN KEY (ingredient_id) REFERENCES public.restaurants_ingredient(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_movement
    ADD CONSTRAINT restaurants_movement_order_id_ec30fa3c_fk_orders_order_id FOREIGN KEY (order_id) REFERENCES public.orders_order(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_openinghours
    ADD CONSTRAINT restaurants_openingh_branch_id_1cdbd7c8_fk_restauran FOREIGN KEY (branch_id) REFERENCES public.restaurants_branch(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_recipe
    ADD CONSTRAINT restaurants_recipe_ingredient_id_82189216_fk_restauran FOREIGN KEY (ingredient_id) REFERENCES public.restaurants_ingredient(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_recipe
    ADD CONSTRAINT restaurants_recipe_item_id_23ec26f6_fk_menus_menuitem_id FOREIGN KEY (item_id) REFERENCES public.menus_menuitem(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_reservation
    ADD CONSTRAINT restaurants_reservat_table_id_2ac0dd3f_fk_restauran FOREIGN KEY (table_id) REFERENCES public.restaurants_table(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_table
    ADD CONSTRAINT restaurants_table_assigned_to_id_def6652f_fk_accounts_ FOREIGN KEY (assigned_to_id) REFERENCES public.accounts_employeeprofile(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_table
    ADD CONSTRAINT restaurants_table_floor_id_c374a007_fk_restaurants_floor_id FOREIGN KEY (floor_id) REFERENCES public.restaurants_floor(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.restaurants_tablesession
    ADD CONSTRAINT restaurants_tableses_table_id_b5411e57_fk_restauran FOREIGN KEY (table_id) REFERENCES public.restaurants_table(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.token_blacklist_blacklistedtoken
    ADD CONSTRAINT token_blacklist_blacklistedtoken_token_id_3cc7fe56_fk FOREIGN KEY (token_id) REFERENCES public.token_blacklist_outstandingtoken(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.token_blacklist_outstandingtoken
    ADD CONSTRAINT token_blacklist_outs_user_id_83bc629a_fk_auth_user FOREIGN KEY (user_id) REFERENCES public.auth_user(id) DEFERRABLE INITIALLY DEFERRED;
