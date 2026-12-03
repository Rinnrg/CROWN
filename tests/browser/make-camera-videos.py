# Membuat video kamera virtual (y4m) dari foto label untuk tests/browser/e2e-camera.mjs
# Chromium: --use-fake-device-for-media-stream --use-file-for-fake-video-capture=/tmp/cam_box.y4m
from PIL import Image
def y4m(img, path, W=1280, H=720, frames=8):
    bg = Image.new("RGB", (W, H), (70, 70, 70)); bg.paste(img, ((W - img.width) // 2, (H - img.height) // 2))
    ycc = bg.convert("YCbCr"); Y = ycc.getchannel(0).tobytes()
    cb = ycc.getchannel(1).resize((W // 2, H // 2), Image.BILINEAR).tobytes(); cr = ycc.getchannel(2).resize((W // 2, H // 2), Image.BILINEAR).tobytes()
    with open(path, "wb") as f:
        f.write(f"YUV4MPEG2 W{W} H{H} F10:1 Ip A1:1 C420jpeg\n".encode())
        for _ in range(frames): f.write(b"FRAME\n" + Y + cb + cr)
FX = "tests/fixtures/"
y4m(Image.open(FX + "label-box.jpg").convert("RGB"), "/tmp/cam_box.y4m")
folder = Image.open(FX + "label-folder.jpg").convert("RGB").rotate(-45, expand=True, fillcolor=(255, 255, 255), resample=Image.BICUBIC)
y4m(folder.crop((0, 0, min(folder.width, 1200), min(folder.height, 700))), "/tmp/cam_folder_straight.y4m")
