# Rafta e-posta şablonları

Supabase → Authentication → Emails → Templates altında her şablonun **Body** alanına ilgili dosyanın tamamını yapıştır.
Şablonlar kullanıcının diline göre (kayıtta seçilen `locale`) Türkçe ya da İngilizce görünür.

| Supabase şablonu | Dosya | Konu (Subject) |
|---|---|---|
| Confirm signup | confirm-signup.html | `Rafta doğrulama kodun / Your Rafta code: {{ .Token }}` |
| Reset Password | reset-password.html | `Rafta şifre sıfırlama kodun / Your Rafta reset code: {{ .Token }}` |
| Magic Link | magic-link.html | `Rafta giriş kodun / Your Rafta sign-in code: {{ .Token }}` |
| Change Email Address | change-email.html | `Rafta e-posta onayı / Confirm your Rafta email` |

Gönderim Gmail SMTP ile yapılır (smtp.gmail.com, port 465, Gmail uygulama şifresi). Şifre bu depoya yazılmaz.
