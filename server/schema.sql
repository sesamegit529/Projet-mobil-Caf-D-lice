create table if not exists menu_items (
  id varchar(80) primary key,
  name varchar(160) not null,
  category varchar(120) not null default 'Autres',
  description text not null,
  price decimal(10, 2) not null check (price >= 0),
  image text not null,
  available tinyint(1) not null default 1,
  sort_order int not null default 999
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists users (
  id bigint unsigned primary key auto_increment,
  full_name varchar(160) not null,
  email varchar(190) not null unique,
  phone varchar(40) not null,
  password_hash varchar(255) not null,
  role enum('client', 'admin', 'cashier') not null default 'client',
  created_at timestamp not null default current_timestamp
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

alter table users add column if not exists role enum('client', 'admin', 'cashier') not null default 'client';
alter table users modify column role enum('client', 'admin', 'cashier') not null default 'client';

create table if not exists user_sessions (
  token_hash char(64) primary key,
  user_id bigint unsigned not null,
  expires_at timestamp not null,
  created_at timestamp not null default current_timestamp,
  constraint user_sessions_user_fk foreign key (user_id) references users(id) on delete cascade
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists orders (
  id bigint unsigned primary key auto_increment,
  local_order_id varchar(80) not null,
  table_number int not null check (table_number > 0),
  total decimal(10, 2) not null check (total >= 0),
  currency varchar(8) not null default 'DT',
  status varchar(40) not null default 'pending',
  user_id bigint unsigned,
  payment_method varchar(20) not null default 'cash',
  subtotal decimal(10, 2) not null default 0,
  discount decimal(10, 2) not null default 0,
  promo_code varchar(40),
  created_at timestamp not null default current_timestamp
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

alter table orders add column if not exists user_id bigint unsigned;
alter table orders add column if not exists payment_method varchar(20) not null default 'cash';
alter table orders add column if not exists subtotal decimal(10, 2) not null default 0;
alter table orders add column if not exists discount decimal(10, 2) not null default 0;
alter table orders add column if not exists promo_code varchar(40);

create table if not exists order_items (
  id bigint unsigned primary key auto_increment,
  order_id bigint unsigned not null,
  menu_item_id varchar(80),
  name varchar(160) not null,
  category varchar(120) not null default '',
  price decimal(10, 2) not null check (price >= 0),
  quantity int not null check (quantity > 0),
  line_total decimal(10, 2) not null check (line_total >= 0),
  constraint order_items_order_fk foreign key (order_id) references orders(id) on delete cascade
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create index if not exists orders_created_at_idx on orders (created_at);
create index if not exists orders_table_number_idx on orders (table_number);
create index if not exists order_items_order_id_idx on order_items (order_id);

insert into menu_items (id, name, category, description, price, image, available, sort_order)
values
  ('espresso', 'Espresso', 'Cafes', 'Un espresso fort et riche.', 5.00, 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=420&q=80', 1, 1),
  ('cappuccino', 'Cappuccino', 'Cafes', 'Cremeux et delicieux.', 7.00, 'https://images.unsplash.com/photo-1534778101976-62847782c213?auto=format&fit=crop&w=420&q=80', 1, 2),
  ('latte', 'Latte', 'Cafes', 'Cafe au lait onctueux.', 7.00, 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=420&q=80', 1, 3),
  ('the-vert', 'The Vert', 'Boissons', 'The vert naturel.', 4.00, 'https://images.unsplash.com/photo-1564890369478-c89ca6d9cde9?auto=format&fit=crop&w=420&q=80', 1, 4),
  ('cheesecake', 'Cheesecake', 'Desserts', 'Gateau au fromage doux.', 8.00, 'https://images.unsplash.com/photo-1533134242443-d4fd215305ad?auto=format&fit=crop&w=420&q=80', 1, 5),
  ('croissant', 'Croissant', 'Snacks', 'Feuillete dore au beurre.', 3.50, 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=420&q=80', 1, 6),
  ('sandwich', 'Sandwich Poulet', 'Snacks', 'Poulet grille, salade et sauce maison.', 9.50, 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?auto=format&fit=crop&w=420&q=80', 1, 7),
  ('smoothie', 'Smoothie Fraise', 'Boissons', 'Fraise fraiche et yaourt.', 6.50, 'https://images.unsplash.com/photo-1505252585461-04db1eb84625?auto=format&fit=crop&w=420&q=80', 1, 8),
  ('americano', 'Cafe Americano', 'Cafes', 'Espresso allonge a l eau chaude.', 5.50, 'https://images.unsplash.com/photo-1497636577773-f1231844b336?auto=format&fit=crop&w=420&q=80', 1, 9),
  ('chocolat-chaud', 'Chocolat Chaud', 'Boissons', 'Chocolat fondant et lait chaud onctueux.', 6.00, 'https://images.unsplash.com/photo-1542990253-0d0f5be5f0ed?auto=format&fit=crop&w=420&q=80', 1, 10),
  ('citronnade', 'Citronnade Maison', 'Boissons', 'Citron frais, menthe et glace pilee.', 5.50, 'https://images.unsplash.com/photo-1621263764928-df1444c5e859?auto=format&fit=crop&w=420&q=80', 1, 11),
  ('tiramisu', 'Tiramisu', 'Desserts', 'Creme mascarpone, cafe et cacao.', 8.50, 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?auto=format&fit=crop&w=420&q=80', 1, 12),
  ('fondant-chocolat', 'Fondant au Chocolat', 'Desserts', 'Gateau au chocolat avec un coeur fondant.', 9.00, 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=420&q=80', 1, 13),
  ('pain-chocolat', 'Pain au Chocolat', 'Snacks', 'Viennoiserie feuilletee au chocolat.', 4.00, 'https://images.unsplash.com/photo-1623334044303-241021148842?auto=format&fit=crop&w=420&q=80', 1, 14),
  ('club-sandwich', 'Club Sandwich', 'Snacks', 'Poulet, fromage, tomate et salade.', 11.00, 'https://images.unsplash.com/photo-1567234669003-dce7a7a88821?auto=format&fit=crop&w=420&q=80', 1, 15),
  ('mini-pizza', 'Mini Pizza', 'Snacks', 'Sauce tomate, mozzarella et olives.', 8.00, 'https://images.unsplash.com/photo-1579751626657-72bc17010498?auto=format&fit=crop&w=420&q=80', 1, 16),
  ('burger-maison', 'Burger Maison', 'Plats', 'Steak, cheddar, salade, tomate et sauce maison.', 16.00, 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=420&q=80', 1, 17),
  ('pates-poulet', 'Pates au Poulet', 'Plats', 'Pates cremeuses accompagnees de poulet grille.', 15.00, 'https://images.unsplash.com/photo-1473093295043-cdd812d0e601?auto=format&fit=crop&w=420&q=80', 1, 18),
  ('salade-cesar', 'Salade Cesar', 'Plats', 'Poulet grille, laitue, parmesan et croutons.', 13.00, 'https://images.unsplash.com/photo-1546793665-c74683f339c1?auto=format&fit=crop&w=420&q=80', 1, 19),
  ('jus-orange', 'Jus d Orange Frais', 'Boissons', 'Oranges fraichement pressees, sans sucre ajoute.', 6.00, 'https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=420&q=80', 1, 20),
  ('mojito-menthe', 'Mojito Menthe', 'Boissons', 'Citron vert, menthe fraiche et eau gazeuse.', 7.00, 'https://images.unsplash.com/photo-1551538827-9c037cb4f32a?auto=format&fit=crop&w=420&q=80', 1, 21),
  ('gaufre-fruits', 'Gaufre aux Fruits', 'Desserts', 'Gaufre chaude, fruits frais et sauce chocolat.', 10.00, 'https://images.unsplash.com/photo-1562376552-0d160a2f238d?auto=format&fit=crop&w=420&q=80', 1, 22)
on duplicate key update
  name = values(name),
  category = values(category),
  description = values(description),
  price = values(price),
  image = values(image),
  available = values(available),
  sort_order = values(sort_order);
