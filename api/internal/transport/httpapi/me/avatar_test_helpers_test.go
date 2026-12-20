package me_test

import (
	"bytes"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"mime/multipart"
	"testing"

	"github.com/stretchr/testify/require"
)

func avatarTestPNG(t *testing.T, width, height int, fill color.Color) []byte {
	t.Helper()

	img := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.Draw(img, img.Bounds(), &image.Uniform{C: fill}, image.Point{}, draw.Src)
	var out bytes.Buffer
	require.NoError(t, png.Encode(&out, img))

	return out.Bytes()
}

func avatarTestMultipart(t *testing.T, field, filename string, data []byte) (*bytes.Buffer, string) {
	t.Helper()

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile(field, filename)
	require.NoError(t, err)
	_, err = part.Write(data)
	require.NoError(t, err)
	require.NoError(t, writer.Close())

	return &body, writer.FormDataContentType()
}

func avatarTestMultipartWithExactSize(t *testing.T, targetSize int, field, filename string, data []byte) (*bytes.Buffer, string) {
	t.Helper()

	const boundary = "avatar-test-boundary"
	build := func(padding []byte) *bytes.Buffer {
		var body bytes.Buffer
		writer := multipart.NewWriter(&body)
		require.NoError(t, writer.SetBoundary(boundary))
		part, err := writer.CreateFormFile(field, filename)
		require.NoError(t, err)
		_, err = part.Write(data)
		require.NoError(t, err)
		require.NoError(t, writer.WriteField("padding", string(padding)))
		require.NoError(t, writer.Close())

		return &body
	}

	base := build(nil)
	delta := targetSize - base.Len()
	require.GreaterOrEqual(t, delta, 0)
	body := build(bytes.Repeat([]byte("x"), delta))
	require.Equal(t, targetSize, body.Len())

	return body, "multipart/form-data; boundary=" + boundary
}

func avatarTestMultipartWithoutFile(t *testing.T) (*bytes.Buffer, string) {
	t.Helper()

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	require.NoError(t, writer.WriteField("other", "value"))
	require.NoError(t, writer.Close())

	return &body, writer.FormDataContentType()
}
