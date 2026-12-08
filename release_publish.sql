INSERT INTO public.app_releases (version_name, version_code, notes, min_android, download_url, sha256, size_bytes, mandatory, status, published_at)
VALUES ('3.1.4', 30104, 'Live video classes with a shared board, data saver for weak networks, and message alerts.', 24, 'https://github.com/yalerimatechnologies-eng/AUTHALY-LEARN/releases/download/v3.1.4/authaly-3.1.4.apk', '2dc4ae8120182b21db745a61f04e824ac0f53e3c5a9b31a4f5e47baecd50388e', 2714760, false, 'published', now())
ON CONFLICT (version_code) DO UPDATE SET notes = EXCLUDED.notes, download_url = EXCLUDED.download_url, sha256 = EXCLUDED.sha256,
  size_bytes = EXCLUDED.size_bytes, status = 'published', published_at = now(), withdrawn_at = NULL, withdraw_reason = NULL;
INSERT INTO public.app_releases (version_name, version_code, notes, min_android, download_url, sha256, size_bytes, mandatory, status, published_at)
VALUES ('3.1.5', 30105, 'Students now stay in class when the connection drops. Your teacher can choose who joins a live class. Cleaner in-app cards instead of browser popups. Better live video on mobile networks.', 24, 'https://github.com/yalerimatechnologies-eng/AUTHALY-LEARN/releases/download/v3.1.5/authaly-3.1.5.apk', '8c8a770fee852b04e480e68ad9f2d16c6ef0cb194c2360d9fa0552ac219eca61', 2714760, false, 'published', now())
ON CONFLICT (version_code) DO UPDATE SET notes = EXCLUDED.notes, download_url = EXCLUDED.download_url, sha256 = EXCLUDED.sha256,
  size_bytes = EXCLUDED.size_bytes, status = 'published', published_at = now(), withdrawn_at = NULL, withdraw_reason = NULL;
INSERT INTO public.app_releases (version_name, version_code, notes, min_android, download_url, sha256, size_bytes, mandatory, status, published_at)
VALUES ('3.1.6', 30106, 'A student the teacher accepts can speak straight away. Clearer download page. Live class stability fixes.', 24, 'https://github.com/yalerimatechnologies-eng/AUTHALY-LEARN/releases/download/v3.1.6/authaly-3.1.6.apk', 'e9e2401b2ec2825473f653588951479a3dcad2b8a6613ccadad4f0ba46d9d5b4', 2714760, false, 'published', now())
ON CONFLICT (version_code) DO UPDATE SET notes = EXCLUDED.notes, download_url = EXCLUDED.download_url, sha256 = EXCLUDED.sha256,
  size_bytes = EXCLUDED.size_bytes, status = 'published', published_at = now(), withdrawn_at = NULL, withdraw_reason = NULL;
