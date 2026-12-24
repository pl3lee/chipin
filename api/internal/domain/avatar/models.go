// Package avatar holds profile photo URL, validation and re-encoding rules.
package avatar

import (
	"bytes"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"strings"

	"github.com/disintegration/imaging"
	"github.com/google/uuid"
)

const (
	MaxBytes       int64 = 5 << 20
	MaxPixels      int64 = 16_000_000
	maxDimension   int   = 512
	localURLPrefix       = "/v1/avatars/"
)

type Format string

const (
	FormatJPEG Format = "jpeg"
	FormatPNG  Format = "png"
)

func (f Format) Extension() string {
	switch f {
	case FormatJPEG:
		return ".jpg"
	case FormatPNG:
		return ".png"
	default:
		return ""
	}
}

func (f Format) ContentType() string {
	switch f {
	case FormatJPEG:
		return "image/jpeg"
	case FormatPNG:
		return "image/png"
	default:
		return ""
	}
}

type Image struct {
	Format Format
	Data   []byte
}

type File struct {
	ContentType string
	Reader      io.ReadCloser
}

func LocalURL(id uuid.UUID) string {
	return localURLPrefix + id.String()
}

func ParseLocalURL(raw string) (uuid.UUID, bool) {
	rest, ok := strings.CutPrefix(strings.TrimSpace(raw), localURLPrefix)
	if !ok || rest == "" {
		return uuid.Nil, false
	}
	id, err := uuid.Parse(rest)
	if err != nil || id == uuid.Nil || id.String() != rest {
		return uuid.Nil, false
	}

	return id, true
}

func Normalize(data []byte) (Image, error) {
	if len(data) == 0 {
		return Image{}, ErrEmpty
	}
	if int64(len(data)) > MaxBytes {
		return Image{}, ErrTooLarge
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width <= 0 || config.Height <= 0 {
		return Image{}, ErrUnsupported
	}
	switch format {
	case "jpeg", "png":
	default:
		return Image{}, ErrUnsupported
	}
	if int64(config.Width)*int64(config.Height) > MaxPixels {
		return Image{}, ErrTooManyPixels
	}
	decoded, err := imaging.Decode(bytes.NewReader(data), imaging.AutoOrientation(true))
	if err != nil {
		return Image{}, ErrUnsupported
	}
	decoded = imaging.Fit(decoded, maxDimension, maxDimension, imaging.Lanczos)
	var encoded bytes.Buffer
	switch format {
	case "jpeg":
		if err := jpeg.Encode(&encoded, decoded, &jpeg.Options{Quality: 90}); err != nil {
			return Image{}, fmt.Errorf("encode jpeg avatar: %w", err)
		}
		return Image{Format: FormatJPEG, Data: encoded.Bytes()}, nil
	case "png":
		encoder := png.Encoder{CompressionLevel: png.BestCompression}
		if err := encoder.Encode(&encoded, decoded); err != nil {
			return Image{}, fmt.Errorf("encode png avatar: %w", err)
		}
		return Image{Format: FormatPNG, Data: encoded.Bytes()}, nil
	default:
		return Image{}, ErrUnsupported
	}
}
