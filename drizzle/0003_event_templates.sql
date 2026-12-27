-- イベントを作るときに選ぶテンプレート。ブロックは、公式の配置情報をもとに後で足す。
INSERT INTO "event_templates" ("id", "name", "space_pattern", "hall_labels", "block_labels", "has_ab_side") VALUES
	('6f1d2c1e-3b52-4c0e-9a55-0d6a4c1b7e01', 'コミケ', '^(?<hall>[東西南])(?<hallNumber>[1-8]*)(?<block>[A-Za-zァ-ヶぁ-ゖ])-?(?<number>[0-9]{2})(?<side>ab|a|b)$', '{東,西,南}', '{}', true),
	('6f1d2c1e-3b52-4c0e-9a55-0d6a4c1b7e02', '汎用', NULL, '{}', '{}', false);
