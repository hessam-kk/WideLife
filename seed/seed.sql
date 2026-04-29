INSERT INTO goals (title, why, status, priority, horizon, color, due_date, progress_manual, sort_order, created_at, updated_at) VALUES
('Apply to university', 'Open my future academic and career path', 'active', 5, '6 months', '#6366f1', NULL, NULL, 0, datetime('now'), datetime('now')),
('Publish a paper', 'Build research experience and credibility', 'active', 4, '1 year', '#10b981', NULL, NULL, 1, datetime('now'), datetime('now')),
('Sleep well', 'Protect energy, focus, and health', 'active', 5, 'life', '#06b6d4', NULL, NULL, 2, datetime('now'), datetime('now'));

INSERT INTO subtasks (goal_id, title, done, due_date, sort_order, created_at, updated_at) VALUES
((SELECT id FROM goals WHERE title = 'Apply to university'), 'Shortlist universities', 0, NULL, 0, datetime('now'), datetime('now')),
((SELECT id FROM goals WHERE title = 'Apply to university'), 'Prepare transcripts', 0, NULL, 1, datetime('now'), datetime('now')),
((SELECT id FROM goals WHERE title = 'Apply to university'), 'Draft personal statement', 0, NULL, 2, datetime('now'), datetime('now')),
((SELECT id FROM goals WHERE title = 'Apply to university'), 'Request recommendation letters', 0, NULL, 3, datetime('now'), datetime('now')),
((SELECT id FROM goals WHERE title = 'Publish a paper'), 'Choose research topic', 0, NULL, 0, datetime('now'), datetime('now')),
((SELECT id FROM goals WHERE title = 'Publish a paper'), 'Read related work', 0, NULL, 1, datetime('now'), datetime('now')),
((SELECT id FROM goals WHERE title = 'Publish a paper'), 'Write outline', 0, NULL, 2, datetime('now'), datetime('now')),
((SELECT id FROM goals WHERE title = 'Publish a paper'), 'Create first draft', 0, NULL, 3, datetime('now'), datetime('now')),
((SELECT id FROM goals WHERE title = 'Sleep well'), 'Set consistent bedtime', 0, NULL, 0, datetime('now'), datetime('now')),
((SELECT id FROM goals WHERE title = 'Sleep well'), 'No phone 30 minutes before bed', 0, NULL, 1, datetime('now'), datetime('now')),
((SELECT id FROM goals WHERE title = 'Sleep well'), 'Keep bedroom dark', 0, NULL, 2, datetime('now'), datetime('now'));
