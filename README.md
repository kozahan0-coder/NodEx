# NodEx

**Kendi sunucunu oluştur. Arkadaşlarınla doğrudan bağlantı kur.**

NodEx, Windows ve Ubuntu üzerinde çalışan, tarayıcıdan misafir katılımını destekleyen self-hosted mesajlaşma, sesli görüşme ve ekran paylaşımı uygulamasıdır.

[![Son sürüm](https://img.shields.io/badge/Release-6.0.0%20Stability-2563eb)](https://github.com/kozahan0-coder/NodEx/releases/latest)

## İndir / Download

| Platform | Kurulum dosyası |
| --- | --- |
| Windows x64 | [Windows Setup (.exe)](https://github.com/kozahan0-coder/NodEx/releases/download/nodex-v6.0.0-stability/NodEx-6.0.0-Windows-x64-Setup.exe) |
| Ubuntu 24.04 amd64 | [Ubuntu Package (.deb)](https://github.com/kozahan0-coder/NodEx/releases/download/nodex-v6.0.0-stability/NodEx-6.0.0-Ubuntu-amd64.deb) |

[Son sürüm ve yayın notları](https://github.com/kozahan0-coder/NodEx/releases/latest) · [SHA-256 doğrulama dosyası](https://github.com/kozahan0-coder/NodEx/releases/download/nodex-v6.0.0-stability/SHA256SUMS.txt)

### Başlangıç

Windows'ta kurulum dosyasını çalıştır. Ubuntu'da indirdiğin dosyanın bulunduğu klasörde:

```bash
sudo apt install ./NodEx-6.0.0-Ubuntu-amd64.deb
```

1. NodEx'i aç ve **Sunucu oluştur** seçeneğini onayla.
2. Oda davet bağlantısını oluştur ve panoya kopyala.
3. Bağlantıyı arkadaşlarınla paylaş.
4. Misafirler bağlantıyı tarayıcıda açıp takma adlarıyla katılabilir; ayrıca uygulama kurmaları gerekmez.

Sunucuyu oluşturan kişinin uygulaması açık kalmalıdır.

## Özellikler

- MLS tabanlı uçtan uca şifreli oda mesajları.
- Tek kullanımlık HTTPS davet bağlantıları.
- Dört üyeye kadar WebRTC sesli görüşme ve ekran paylaşımı.
- RNNoise gürültü azaltma, bas-konuş ve yeniden bağlantı.
- Temel kullanım için ücretli sunucu veya hesap gerektirmeyen yerel sunucu modeli.

## Stability doğrulaması

Windows ve Ubuntu için gerçek paket kurulumu, normal açılış, sunucu oluşturma, davet kopyalama, ayrı tarayıcıda misafir katılımı, mesaj teslimi ve kaldırma kontrolleri başarılıdır.

[Kabul testleri](https://github.com/kozahan0-coder/NodEx/actions/runs/46832291425) · [Yayın doğrulaması](https://github.com/kozahan0-coder/NodEx/actions/runs/46838002923)

## Bilinen sınırlar

Quick Tunnel geçicidir ve hizmet garantisi yoktur. Doğrudan WebRTC bağlantısında katılımcılar birbirlerinin IP adreslerini görebilir; bazı ağlarda ayrıca TURN gerekir. Fiziksel donanım, ayrı internet ağlarında medya performansı ve yüksek çözünürlükte 60 FPS doğrulanmış değildir. Windows kurulum dosyası imzasızdır; bağımsız güvenlik denetimi yapılmamıştır.

## Source & development

NodEx is a self-hosted communication application with encrypted room messages, voice calls, screen sharing and browser guest access. The current V6 implementation is maintained in [`v6-self-hosted`](https://github.com/kozahan0-coder/NodEx/tree/v6-self-hosted). Older V5 materials are retained for development history; they are not the current download.

- [Technical documentation](https://github.com/kozahan0-coder/NodEx/tree/v6-self-hosted/selfhost)
- [Report an issue](https://github.com/kozahan0-coder/NodEx/issues)

Existing package and storage identifiers are intentionally preserved for installation compatibility.
