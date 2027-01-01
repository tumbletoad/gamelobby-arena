"""Images as numpy arrays. Row 0 is the top. Colour arrays are linear unless a name says otherwise."""
import os
import numpy as np
import OpenImageIO as oiio


def to_srgb(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-8), 1 / 2.4) - 0.055).astype(np.float32)


def to_linear(x):
    x = np.asarray(x, np.float32)
    return np.where(x <= 0.04045, x / 12.92, np.power((x + 0.055) / 1.055, 2.4)).astype(np.float32)


def rgb(hexcode):
    """'#8a867c' to a linear colour."""
    h = hexcode.lstrip('#')
    return to_linear(np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32))


def write(path, data, bits=None, half=True):
    """Writes PNG (values 0..1 as they are, no colour conversion) or EXR. bits is 8 or 16 for PNG."""
    data = np.asarray(data, np.float32)
    if data.ndim == 2:
        data = data[..., None]
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    h, w, c = data.shape
    if path.endswith('.png'):
        bits = bits or 8
        top = 65535 if bits == 16 else 255
        if bits == 8:  # half a step of noise hides banding in slow gradients
            data = data + (np.random.default_rng(1).random((h, w, 1), np.float32) - 0.5) / 255 * 0.9
        raw = np.clip(np.round(data * top), 0, top).astype(np.uint16 if bits == 16 else np.uint8)
        spec = oiio.ImageSpec(w, h, c, 'uint16' if bits == 16 else 'uint8')
        spec.attribute('oiio:UnassociatedAlpha', 1)      # colour is straight. Without this the writer divides it by alpha.
    else:
        raw = data.astype(np.float16 if half else np.float32)
        spec = oiio.ImageSpec(w, h, c, 'half' if half else 'float')
        spec.attribute('compression', 'zip')
    out = oiio.ImageOutput.create(path)
    if not out or not out.open(path, spec):
        raise RuntimeError('Cannot write ' + path)
    ok = out.write_image(np.ascontiguousarray(raw))
    out.close()
    if not ok:
        raise RuntimeError('Cannot write ' + path)
    return path


def read(path):
    """Returns float32 (h, w, channels) without colour conversion."""
    keep = oiio.ImageSpec()
    keep.attribute('oiio:UnassociatedAlpha', 1)
    buf = oiio.ImageInput.open(path, keep)
    if not buf:
        raise RuntimeError('Cannot read ' + path)
    data = buf.read_image('float')
    buf.close()
    data = np.asarray(data, np.float32)
    return data if data.ndim == 3 else data[..., None]


def from_blender(image):
    """Pixels of a bpy image, row 0 on top."""
    w, h = image.size
    px = np.empty(w * h * image.channels, np.float32)
    image.pixels.foreach_get(px)
    return px.reshape(h, w, image.channels)[::-1].copy()


def dilate(data, mask, steps=16):
    """Grows valid texels (mask > 0) outward so that filtering never picks up empty ones."""
    data, mask = data.copy(), mask > 0
    for _ in range(steps):
        if mask.all():
            break
        total = np.zeros_like(data)
        count = np.zeros(mask.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            m = np.roll(mask, (dy, dx), (0, 1))
            if dy == 1: m[0] = False
            if dy == -1: m[-1] = False
            if dx == 1: m[:, 0] = False
            if dx == -1: m[:, -1] = False
            total += np.roll(data, (dy, dx), (0, 1)) * m[..., None]
            count += m
        grow = ~mask & (count > 0)
        data[grow] = total[grow] / count[grow][:, None]
        mask |= grow
    return data
