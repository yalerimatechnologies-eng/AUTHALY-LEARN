INSERT INTO public.app_releases (version_name, version_code, notes, min_android, download_url, sha256, size_bytes, mandatory, status, published_at)
VALUES ('3.2.3', 30203, 'latest changes', 24, 'https://github.com/yalerimatechnologies-eng/AUTHALY-LEARN/releases/download/v3.2.3/authaly-3.2.3.apk', 'c7c7a64c779b6dc396955fcb18364bf63f1d4d0b56d5a97674b49650c6e5f3de', 2739428, false, 'published', now())
ON CONFLICT (version_code) DO UPDATE SET notes = EXCLUDED.notes, download_url = EXCLUDED.download_url, sha256 = EXCLUDED.sha256,
  size_bytes = EXCLUDED.size_bytes, status = 'published', published_at = now(), withdrawn_at = NULL, withdraw_reason = NULL;
INSERT INTO public.app_releases (version_name, version_code, notes, min_android, download_url, sha256, size_bytes, mandatory, status, published_at)
VALUES ('3.2.4', 30204, 'stable live sessions, branding, clearer voice, files, avatars, hands, glass look', 24, 'https://github.com/yalerimatechnologies-eng/AUTHALY-LEARN/releases/download/v3.2.4/authaly-3.2.4.apk', '94ef95e436543ff1db8284f63acd870db757b579a1ca21c6d01115e629248cf3', 2735332, false, 'published', now())
ON CONFLICT (version_code) DO UPDATE SET notes = EXCLUDED.notes, download_url = EXCLUDED.download_url, sha256 = EXCLUDED.sha256,
  size_bytes = EXCLUDED.size_bytes, status = 'published', published_at = now(), withdrawn_at = NULL, withdraw_reason = NULL;
INSERT INTO public.app_releases (version_name, version_code, notes, min_android, download_url, sha256, size_bytes, mandatory, status, published_at)
VALUES ('3.2.5', 30205, 'big glass design, Whats new page, live design', 24, 'https://github.com/yalerimatechnologies-eng/AUTHALY-LEARN/releases/download/v3.2.5/authaly-3.2.5.apk', '81bab9ba466e129ac5caf433c635a4efad162f683476c7f90c36391ba68f2f05', 2739598, false, 'published', now())
ON CONFLICT (version_code) DO UPDATE SET notes = EXCLUDED.notes, download_url = EXCLUDED.download_url, sha256 = EXCLUDED.sha256,
  size_bytes = EXCLUDED.size_bytes, status = 'published', published_at = now(), withdrawn_at = NULL, withdraw_reason = NULL;
INSERT INTO public.app_releases (version_name, version_code, notes, min_android, download_url, sha256, size_bytes, mandatory, status, published_at)
VALUES ('3.2.6', 30206, 'latest changes', 24, 'https://github.com/yalerimatechnologies-eng/AUTHALY-LEARN/releases/download/v3.2.6/authaly-3.2.6.apk', 'e58735dd1c0dc9421984593cbd63d67ce07ec9cae46f15421a659506a9e5337d', 2743694, false, 'published', now())
ON CONFLICT (version_code) DO UPDATE SET notes = EXCLUDED.notes, download_url = EXCLUDED.download_url, sha256 = EXCLUDED.sha256,
  size_bytes = EXCLUDED.size_bytes, status = 'published', published_at = now(), withdrawn_at = NULL, withdraw_reason = NULL;
