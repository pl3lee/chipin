package avatar

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/color"
	"image/draw"
	"image/gif"
	"image/jpeg"
	"image/png"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestLocalURLRoundTrip(t *testing.T) {
	t.Parallel()

	id := uuid.MustParse("0195df03-b401-7000-8000-00000000a001")
	url := LocalURL(id)
	require.Equal(t, "/v1/avatars/0195df03-b401-7000-8000-00000000a001", url)

	parsed, ok := ParseLocalURL(url)
	require.True(t, ok)
	require.Equal(t, id, parsed)

	invalid := []string{
		"",
		"/v1/avatars/",
		"/v1/avatars/not-a-uuid",
		"/v1/avatars/" + id.String() + "?v=1",
		"https://images.example.test/" + id.String(),
		"/v1/avatars/" + uuid.Nil.String(),
	}
	for _, value := range invalid {
		_, parsedOK := ParseLocalURL(value)
		require.False(t, parsedOK, value)
	}
}

func TestNormalizeReencodesAndStripsMetadata(t *testing.T) {
	t.Parallel()

	marker := "hidden-profile-metadata"
	tests := []struct {
		name          string
		data          []byte
		wantFormat    Format
		wantDecoded   string
		wantExtension string
	}{
		{
			name:          "png text chunk",
			data:          avatarTestPNGWithMetadata(t, marker),
			wantFormat:    FormatPNG,
			wantDecoded:   "png",
			wantExtension: ".png",
		},
		{
			name:          "jpeg exif segment",
			data:          avatarTestJPEGWithMetadata(t, marker),
			wantFormat:    FormatJPEG,
			wantDecoded:   "jpeg",
			wantExtension: ".jpg",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			require.Contains(t, string(tt.data), marker, "the fixture carries metadata before normalization")
			normalized, err := Normalize(tt.data)
			require.NoError(t, err)
			require.Equal(t, tt.wantFormat, normalized.Format)
			require.Equal(t, tt.wantExtension, normalized.Format.Extension())
			require.NotContains(t, string(normalized.Data), marker)
			config, format, err := image.DecodeConfig(bytes.NewReader(normalized.Data))
			require.NoError(t, err)
			require.Equal(t, tt.wantDecoded, format)
			require.Equal(t, 2, config.Width)
			require.Equal(t, 2, config.Height)
			_, _, err = image.Decode(bytes.NewReader(normalized.Data))
			require.NoError(t, err)
		})
	}
}

func TestNormalizeAppliesOrientationAndDownscalesLongestEdge(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		data       []byte
		wantFormat Format
		wantWidth  int
		wantHeight int
	}{
		{
			name:       "landscape downscaled",
			data:       avatarTestPNGSize(t, 1024, 256),
			wantFormat: FormatPNG,
			wantWidth:  512,
			wantHeight: 128,
		},
		{
			name:       "portrait downscaled",
			data:       avatarTestPNGSize(t, 256, 1024),
			wantFormat: FormatPNG,
			wantWidth:  128,
			wantHeight: 512,
		},
		{
			name:       "small image kept",
			data:       avatarTestPNGSize(t, 4, 3),
			wantFormat: FormatPNG,
			wantWidth:  4,
			wantHeight: 3,
		},
		{
			name:       "jpeg exif orientation applied before downscale",
			data:       avatarTestJPEGWithOrientation(t, 800, 400, 6),
			wantFormat: FormatJPEG,
			wantWidth:  256,
			wantHeight: 512,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			normalized, err := Normalize(tt.data)
			require.NoError(t, err)
			require.Equal(t, tt.wantFormat, normalized.Format)
			config, _, err := image.DecodeConfig(bytes.NewReader(normalized.Data))
			require.NoError(t, err)
			require.Equal(t, tt.wantWidth, config.Width)
			require.Equal(t, tt.wantHeight, config.Height)
		})
	}
}

func TestNormalizeRejectsInvalidImages(t *testing.T) {
	t.Parallel()

	validPNG := avatarTestPNG(t)
	tests := []struct {
		name string
		data []byte
		want error
	}{
		{name: "empty", data: nil, want: ErrEmpty},
		{name: "plain text", data: []byte("not an image"), want: ErrUnsupported},
		{name: "gif", data: avatarTestGIF(t), want: ErrUnsupported},
		{name: "truncated png", data: validPNG[:len(validPNG)/2], want: ErrUnsupported},
		{name: "over five mebibytes", data: make([]byte, MaxBytes+1), want: ErrTooLarge},
		{name: "over sixteen megapixels", data: avatarTestTooManyPixelsPNG(), want: ErrTooManyPixels},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			_, err := Normalize(tt.data)
			require.ErrorIs(t, err, tt.want)
		})
	}
}

func avatarTestPNG(t *testing.T) []byte {
	t.Helper()

	img := image.NewRGBA(image.Rect(0, 0, 2, 2))
	draw.Draw(img, img.Bounds(), &image.Uniform{C: color.RGBA{R: 200, G: 40, B: 20, A: 255}}, image.Point{}, draw.Src)
	var out bytes.Buffer
	require.NoError(t, png.Encode(&out, img))

	return out.Bytes()
}

func avatarTestPNGSize(t *testing.T, width, height int) []byte {
	t.Helper()

	img := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.Draw(img, img.Bounds(), &image.Uniform{C: color.RGBA{R: 200, G: 40, B: 20, A: 255}}, image.Point{}, draw.Src)
	var out bytes.Buffer
	require.NoError(t, png.Encode(&out, img))

	return out.Bytes()
}

func avatarTestPNGWithMetadata(t *testing.T, marker string) []byte {
	t.Helper()

	data := avatarTestPNG(t)
	firstLength := int(binary.BigEndian.Uint32(data[8:12]))
	insertAt := 8 + 12 + firstLength
	chunkData := []byte("Comment\x00" + marker)
	chunk := make([]byte, 0, 12+len(chunkData))
	length := make([]byte, 4)
	binary.BigEndian.PutUint32(length, uint32(len(chunkData)))
	chunk = append(chunk, length...)
	chunk = append(chunk, []byte("tEXt")...)
	chunk = append(chunk, chunkData...)
	crc := crc32.ChecksumIEEE(append([]byte("tEXt"), chunkData...))
	crcBytes := make([]byte, 4)
	binary.BigEndian.PutUint32(crcBytes, crc)
	chunk = append(chunk, crcBytes...)
	out := make([]byte, 0, len(data)+len(chunk))
	out = append(out, data[:insertAt]...)
	out = append(out, chunk...)
	out = append(out, data[insertAt:]...)

	return out
}

func avatarTestJPEGWithMetadata(t *testing.T, marker string) []byte {
	t.Helper()

	img := image.NewRGBA(image.Rect(0, 0, 2, 2))
	draw.Draw(img, img.Bounds(), &image.Uniform{C: color.RGBA{R: 20, G: 150, B: 220, A: 255}}, image.Point{}, draw.Src)
	var out bytes.Buffer
	require.NoError(t, jpeg.Encode(&out, img, &jpeg.Options{Quality: 90}))
	data := out.Bytes()
	payload := append([]byte("Exif\x00\x00"), []byte(marker)...)
	segment := []byte{0xFF, 0xE1, byte((len(payload) + 2) >> 8), byte(len(payload) + 2)}
	segment = append(segment, payload...)
	withMetadata := make([]byte, 0, len(data)+len(segment))
	withMetadata = append(withMetadata, data[:2]...)
	withMetadata = append(withMetadata, segment...)
	withMetadata = append(withMetadata, data[2:]...)

	return withMetadata
}

func avatarTestJPEGWithOrientation(t *testing.T, width, height int, orientation uint16) []byte {
	t.Helper()

	img := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.Draw(img, img.Bounds(), &image.Uniform{C: color.RGBA{R: 20, G: 150, B: 220, A: 255}}, image.Point{}, draw.Src)
	var out bytes.Buffer
	require.NoError(t, jpeg.Encode(&out, img, &jpeg.Options{Quality: 90}))
	data := out.Bytes()

	exif := []byte{
		'E', 'x', 'i', 'f', 0, 0,
		'M', 'M', 0x00, 0x2A, 0x00, 0x00, 0x00, 0x08,
		0x00, 0x01,
		0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01,
		byte(orientation >> 8), byte(orientation), 0, 0,
		0, 0, 0, 0,
	}
	segment := []byte{0xFF, 0xE1, byte((len(exif) + 2) >> 8), byte(len(exif) + 2)}
	segment = append(segment, exif...)
	withMetadata := make([]byte, 0, len(data)+len(segment))
	withMetadata = append(withMetadata, data[:2]...)
	withMetadata = append(withMetadata, segment...)
	withMetadata = append(withMetadata, data[2:]...)

	return withMetadata
}

func avatarTestGIF(t *testing.T) []byte {
	t.Helper()

	img := image.NewRGBA(image.Rect(0, 0, 2, 2))
	draw.Draw(img, img.Bounds(), &image.Uniform{C: color.RGBA{R: 255, A: 255}}, image.Point{}, draw.Src)
	var out bytes.Buffer
	require.NoError(t, gif.Encode(&out, img, nil))

	return out.Bytes()
}

func avatarTestTooManyPixelsPNG() []byte {
	const (
		width  = 4001
		height = 4000
	)
	out := append([]byte{}, []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a}...)
	ihdr := make([]byte, 13)
	binary.BigEndian.PutUint32(ihdr[0:4], width)
	binary.BigEndian.PutUint32(ihdr[4:8], height)
	ihdr[8] = 8
	ihdr[9] = 6
	chunk := make([]byte, 0, 25)
	length := make([]byte, 4)
	binary.BigEndian.PutUint32(length, uint32(len(ihdr)))
	chunk = append(chunk, length...)
	chunk = append(chunk, []byte("IHDR")...)
	chunk = append(chunk, ihdr...)
	crc := crc32.ChecksumIEEE(append([]byte("IHDR"), ihdr...))
	crcBytes := make([]byte, 4)
	binary.BigEndian.PutUint32(crcBytes, crc)
	chunk = append(chunk, crcBytes...)
	out = append(out, chunk...)

	return out
}
