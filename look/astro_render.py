"""One-shot 480px display rendering and AstroToo backdrop upload."""
import io
import json
import time
import urllib.request
import uuid



def font(size):
    from PIL import ImageFont
    return ImageFont.truetype("DejaVuSans.ttf",size)


def render(mode, value):
    from PIL import Image, ImageDraw, ImageFont
    image = Image.new("RGB",(480,480),"#101820")
    draw = ImageDraw.Draw(image)
    if mode in ("curtain","saver"):
        import saver
        settings = saver.curtain_settings() if mode == "curtain" else saver.load()
        run = saver.SceneRun(settings,530)
        _, lines, (bg,fg) = run.sample(time.time()%86400,60,30)
        image.paste(bg,(0,0,480,480))
        mono = ImageFont.truetype("DejaVuSansMono.ttf",13)
        for row,line in enumerate(lines):
            inverse = row in run.inverse_rows
            if inverse:
                draw.rectangle((0,row*16,479,row*16+15),fill=fg)
            draw.text((0,row*16),line,font=mono,fill=bg if inverse else fg)
    else:
        player = mode=="player"
        draw.text((24,24),"LK PLAYER" if player else "SIGNAL WINDOW",font=font(20),fill="#a4efd5")
        import player_visuals
        lines = player_visuals.frame(player_visuals.NAMES.index("Waves")+1,60,10,3,True,530)
        mono = ImageFont.truetype("DejaVuSansMono.ttf",13)
        for row,line in enumerate(lines):
            draw.text((0,70+row*15),line,font=mono,fill="#65bcb8")
        entry = (value.get("entry") or {}) if player else {}
        title = (entry.get("title") or "Queue empty") if player else "Albert"
        facefont = font(28)
        words = title.split()
        y = 245
        while words and y < 349:
            line = words.pop(0)
            while words and draw.textlength(line+" "+words[0],font=facefont)<430:
                line += " "+words.pop(0)
            draw.text((24,y),line,font=facefont,fill="white")
            y+=33
        detail = value.get("state","unknown").upper() if player else value
        draw.text((24,365),detail,font=font(20),fill="#a4efd5")
    output = io.BytesIO()
    image.save(output,"JPEG",quality=92)
    return output.getvalue()


def upload(base,picture):
    boundary = uuid.uuid4().hex
    metadata = dict(Command="Device/PatchLocalClockInfo",ReturnCode=0,ClockId=60000,DialAssets="image")
    pieces = []
    for name,filename,mime,data in [
        ("json","cmd.json","application/json",json.dumps(metadata).encode()),
        (str(time.time_ns()),"clock_bg.jpg","application/octet-stream",picture),
    ]:
        header = (f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'
                  f'Content-Type: {mime}\r\nContent-Length: {len(data)}\r\n\r\n')
        pieces.extend([header.encode(),data,b"\r\n"])
    pieces.append(f"--{boundary}--\r\n".encode())
    req = urllib.request.Request(base+"/patch_local_clock",b"".join(pieces),
                                 {"Content-Type":"multipart/form-data; boundary="+boundary})
    with urllib.request.urlopen(req,timeout=45) as response:
        result = json.load(response)
    if result.get("ReturnCode") != 0:
        raise ValueError(result.get("ReturnMessage","Backdrop update failed"))

if __name__ == "__main__":
    import sys
    sys.stdout.buffer.write(render(sys.argv[1],json.load(sys.stdin)))
