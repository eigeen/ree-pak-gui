//! Decoded textures, shown without a round trip through an image file: TSX holds a `Texture`, and `<TextureImage>`
//! draws its pixels by key while TSX keeps it.

use std::sync::{Arc, Mutex, OnceLock, Weak};

use nsh_core::element::ImageSrc;
use nsh_core::prelude::*;
use ree_pak_browser as browser;

/// The pixels of a texture's decoded mip.
struct Pixels {
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}

/// What an image holds: the pixels, shared with the `Texture` they came with.
struct SharedPixels(Arc<Pixels>);

impl AsRef<[u8]> for SharedPixels {
    fn as_ref(&self) -> &[u8] {
        &self.0.rgba
    }
}

/// The pixels of the textures TSX holds, by key; an entry lapses with its `Texture`.
fn shown() -> &'static Mutex<Vec<(u32, Weak<Pixels>)>> {
    static SHOWN: OnceLock<Mutex<Vec<(u32, Weak<Pixels>)>>> = OnceLock::new();
    SHOWN.get_or_init(Mutex::default)
}

/// A texture decoded at one mip, for `<TextureImage>`.
#[class]
pub struct Texture {
    key: u32,
    info: browser::Texture,
    pixels: Arc<Pixels>,
    channels: Channels,
}

/// Which of a texture's channels show.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PropEnum)]
pub enum Channels {
    /// Color over coverage, or color alone when the alpha channel holds data rather than coverage.
    #[default]
    Auto,
    /// Color over the alpha channel as coverage.
    Rgba,
    /// Color, opaque.
    Rgb,
    /// The red channel as gray.
    Red,
    /// The green channel as gray.
    Green,
    /// The blue channel as gray.
    Blue,
    /// The alpha channel as gray.
    Alpha,
}

impl Channels {
    /// Rewrites `rgba` to show these channels; returns the ones shown (`Auto` resolved).
    fn apply(self, rgba: &mut [u8]) -> Channels {
        let shown = match self {
            // An alpha channel holding material data (`_ALBD`, `_ALBM`) is near zero throughout: drawn as coverage,
            // the image would be blank.
            Channels::Auto if rgba.chunks_exact(4).all(|pixel| pixel[3] < 16) => Channels::Rgb,
            Channels::Auto => Channels::Rgba,
            other => other,
        };
        let gray = |rgba: &mut [u8], channel: usize| {
            rgba.chunks_exact_mut(4).for_each(|pixel| {
                let value = pixel[channel];
                pixel.copy_from_slice(&[value, value, value, 255]);
            })
        };
        match shown {
            Channels::Auto | Channels::Rgba => {}
            Channels::Rgb => rgba.chunks_exact_mut(4).for_each(|pixel| pixel[3] = 255),
            Channels::Red => gray(rgba, 0),
            Channels::Green => gray(rgba, 1),
            Channels::Blue => gray(rgba, 2),
            Channels::Alpha => gray(rgba, 3),
        }
        shown
    }

    fn name(self) -> &'static str {
        match self {
            Channels::Auto | Channels::Rgba => "rgba",
            Channels::Rgb => "rgb",
            Channels::Red => "red",
            Channels::Green => "green",
            Channels::Blue => "blue",
            Channels::Alpha => "alpha",
        }
    }
}

impl Texture {
    pub(crate) fn new(mut info: browser::Texture, channels: Channels) -> Self {
        static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(1);
        let key = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let mut rgba = std::mem::take(&mut info.rgba);
        let channels = channels.apply(&mut rgba);
        let pixels = Arc::new(Pixels { width: info.pixel_width, height: info.pixel_height, rgba });
        let mut shown = shown().lock().unwrap();
        shown.retain(|(_, pixels)| pixels.strong_count() > 0);
        shown.push((key, Arc::downgrade(&pixels)));
        Self { key, info, pixels, channels }
    }
}

#[class]
impl Texture {
    /// What `<TextureImage texture>` takes to draw it.
    #[getter]
    pub fn key(&self) -> u32 {
        self.key
    }

    /// The full texture's width: its streamed copy's when it has one.
    #[getter]
    pub fn width(&self) -> u32 {
        self.info.width
    }

    /// The full texture's height.
    #[getter]
    pub fn height(&self) -> u32 {
        self.info.height
    }

    /// The DXGI format, as `BC7_UNORM_SRGB`.
    #[getter]
    pub fn format(&self) -> String {
        self.info.format.clone()
    }

    /// The channels shown: `rgba`, `rgb` or `alpha`; `auto` resolved to one of them.
    #[getter]
    pub fn channels(&self) -> String {
        self.channels.name().to_owned()
    }

    /// The decoded mip's width.
    #[getter]
    pub fn pixel_width(&self) -> u32 {
        self.pixels.width
    }

    /// The decoded mip's height.
    #[getter]
    pub fn pixel_height(&self) -> u32 {
        self.pixels.height
    }
}

/// The props of [`TextureImage`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct TextureImageProps {
    /// A held `Texture`'s `key`.
    pub texture: Prop<u32>,
}

/// A decoded texture's pixels, fitted to the box as an `<Image>` is (`object-contain` and the like apply). Nothing
/// shows for a texture TSX no longer holds.
#[component]
pub fn TextureImage(props: TextureImageProps) -> impl IntoElement {
    image(move || {
        let key = props.texture.get();
        let pixels = shown().lock().unwrap().iter().find(|(k, _)| *k == key).and_then(|(_, pixels)| pixels.upgrade());
        match pixels {
            Some(pixels) => ImageSrc::rgba(pixels.width, pixels.height, SharedPixels(pixels)),
            None => ImageSrc::from(""),
        }
    })
}
