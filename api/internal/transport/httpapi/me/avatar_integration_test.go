//go:build integration
// +build integration

package me_test

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"hash/crc32"
	"image"
	"image/color"
	"image/draw"
	"image/gif"
	"image/jpeg"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	meapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/me"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/require"
)

func TestAvatarRoutes_Integration_UploadReadReplaceRemove(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "photos@example.com", "Photo User")

	png := avatarTestPNG(t, 4, 3, color.RGBA{R: 220, G: 30, B: 40, A: 255})
	status, body := avatarTestUploadStatus(t, client, "photo.png", png)
	require.Equal(t, http.StatusNoContent, status, string(body))

	me := avatarTestMe(t, client)
	require.True(t, strings.HasPrefix(me.AvatarURL, "/v1/avatars/"), me.AvatarURL)
	firstID, err := uuid.Parse(strings.TrimPrefix(me.AvatarURL, "/v1/avatars/"))
	require.NoError(t, err)
	require.Equal(t, uuid.Version(4), firstID.Version(), "each upload gets a fresh random UUID")

	status, headers, downloaded := avatarTestReadAvatar(t, client, me.AvatarURL)
	require.Equal(t, http.StatusOK, status)
	require.Equal(t, "image/png", headers.Get("Content-Type"))
	require.Equal(t, "private, max-age=60", headers.Get("Cache-Control"))
	config, format, err := image.DecodeConfig(bytes.NewReader(downloaded))
	require.NoError(t, err)
	require.Equal(t, "png", format)
	require.Equal(t, 4, config.Width)
	require.Equal(t, 3, config.Height)

	require.Equal(t, []string{firstID.String() + ".png"}, avatarTestAvatarFiles(t, server))

	jpeg := avatarTestJPEG(t, 2, 2, color.RGBA{G: 180, B: 90, A: 255})
	status, body = avatarTestUploadStatus(t, client, "photo.jpg", jpeg)
	require.Equal(t, http.StatusNoContent, status, string(body))

	replaced := avatarTestMe(t, client)
	require.NotEqual(t, me.AvatarURL, replaced.AvatarURL)
	secondID, err := uuid.Parse(strings.TrimPrefix(replaced.AvatarURL, "/v1/avatars/"))
	require.NoError(t, err)

	status, _, _ = avatarTestReadAvatar(t, client, me.AvatarURL)
	require.Equal(t, http.StatusNotFound, status, "the replaced photo URL is retired")
	status, headers, downloaded = avatarTestReadAvatar(t, client, replaced.AvatarURL)
	require.Equal(t, http.StatusOK, status)
	require.Equal(t, "image/jpeg", headers.Get("Content-Type"))
	require.Equal(t, "private, max-age=60", headers.Get("Cache-Control"))
	_, format, err = image.DecodeConfig(bytes.NewReader(downloaded))
	require.NoError(t, err)
	require.Equal(t, "jpeg", format)
	require.Equal(t, []string{secondID.String() + ".jpg"}, avatarTestAvatarFiles(t, server), "the replaced local file is removed")

	resp := client.RequestRaw(t, http.MethodDelete, "/v1/me/avatar", nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.NoError(t, resp.Body.Close())

	cleared := avatarTestMe(t, client)
	require.Empty(t, cleared.AvatarURL)
	status, _, _ = avatarTestReadAvatar(t, client, replaced.AvatarURL)
	require.Equal(t, http.StatusNotFound, status)
	require.Empty(t, avatarTestAvatarFiles(t, server), "clearing removes the local file")
}

func TestAvatarRoutes_Integration_Authorization(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	owner := server.NewAuthenticatedClient(t, "owner-photo@example.com", "Photo Owner")
	viewer := server.NewAuthenticatedClient(t, "viewer-photo@example.com", "Photo Viewer")

	png := avatarTestPNG(t, 2, 2, color.RGBA{R: 20, G: 120, B: 220, A: 255})
	status, body := avatarTestUploadStatus(t, owner, "owner.png", png)
	require.Equal(t, http.StatusNoContent, status, string(body))
	avatarURL := avatarTestMe(t, owner).AvatarURL

	status, _, _ = avatarTestReadAvatar(t, viewer, avatarURL)
	require.Equal(t, http.StatusOK, status, "another signed-in member can read a current photo")

	resp := server.RequestRaw(t, nil, http.MethodGet, avatarURL, nil)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.NoError(t, resp.Body.Close())

	payload, contentType := avatarTestMultipart(t, "file", "owner.png", png)
	resp = server.RequestRaw(t, nil, http.MethodPut, "/v1/me/avatar", payload, apitest.WithHeader("Content-Type", contentType))
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.NoError(t, resp.Body.Close())

	resp = server.RequestRaw(t, nil, http.MethodDelete, "/v1/me/avatar", nil)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.NoError(t, resp.Body.Close())

	readToken := owner.NewAgentToken(t, domainoauth.ScopeRead)
	resp = server.RequestRaw(t, nil, http.MethodGet, avatarURL, nil, apitest.WithHeader("Authorization", "Bearer "+readToken))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NoError(t, resp.Body.Close())

	payload, contentType = avatarTestMultipart(t, "file", "agent.png", png)
	resp = server.RequestRaw(t, nil, http.MethodPut, "/v1/me/avatar", payload,
		apitest.WithHeader("Authorization", "Bearer "+readToken), apitest.WithHeader("Content-Type", contentType))
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.NoError(t, resp.Body.Close())

	status, _, _ = avatarTestReadAvatar(t, viewer, "/v1/avatars/"+uuid.MustParse("0195df03-b401-7000-8000-00000000f999").String())
	require.Equal(t, http.StatusNotFound, status)
	status, _, _ = avatarTestReadAvatar(t, viewer, "/v1/avatars/not-a-uuid")
	require.Equal(t, http.StatusNotFound, status)

	status, body = avatarTestUploadStatus(t, viewer, "viewer.png", png)
	require.Equal(t, http.StatusNoContent, status, string(body))
	require.Equal(t, avatarURL, avatarTestMe(t, owner).AvatarURL, "replacing a photo changes only the caller's profile")
	status, _, _ = avatarTestReadAvatar(t, owner, avatarURL)
	require.Equal(t, http.StatusOK, status)
}

func TestAvatarRoutes_Integration_InvalidImagesLeaveTheOldPhotoIntact(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "invalid-photo@example.com", "Careful User")

	originalPNG := avatarTestPNG(t, 3, 2, color.RGBA{R: 200, G: 100, B: 20, A: 255})
	status, body := avatarTestUploadStatus(t, client, "original.png", originalPNG)
	require.Equal(t, http.StatusNoContent, status, string(body))
	originalURL := avatarTestMe(t, client).AvatarURL
	originalFiles := avatarTestAvatarFiles(t, server)
	status, _, originalBytes := avatarTestReadAvatar(t, client, originalURL)
	require.Equal(t, http.StatusOK, status)

	tests := []struct {
		name       string
		filename   string
		data       []byte
		missing    bool
		wantDetail string
	}{
		{name: "empty file", filename: "empty.png", data: nil, wantDetail: "avatar file is empty"},
		{name: "not an image", filename: "photo.png", data: []byte("plain text"), wantDetail: "avatar must be a JPEG or PNG image"},
		{name: "gif", filename: "photo.gif", data: avatarTestGIF(t), wantDetail: "avatar must be a JPEG or PNG image"},
		{name: "truncated png", filename: "photo.png", data: originalPNG[:len(originalPNG)/2], wantDetail: "avatar must be a JPEG or PNG image"},
		{name: "too many pixels", filename: "huge.png", data: avatarTestTooManyPixelsPNG(), wantDetail: "avatar must be 16 megapixels or smaller"},
		{name: "over five mebibytes", filename: "large.png", data: bytes.Repeat([]byte{0x89}, 5<<20+1), wantDetail: "avatar must be 5 MiB or smaller"},
		{name: "missing file field", missing: true, wantDetail: "file is required"},
	}

	for _, tt := range tests {
		payload, contentType := avatarTestMultipart(t, "file", tt.filename, tt.data)
		if tt.missing {
			payload, contentType = avatarTestMultipartWithoutFile(t)
		}
		resp := client.RequestRaw(t, http.MethodPut, "/v1/me/avatar", payload, apitest.WithHeader("Content-Type", contentType))
		raw, err := io.ReadAll(resp.Body)
		require.NoError(t, err)
		require.NoError(t, resp.Body.Close())
		require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode, "%s: %s", tt.name, string(raw))

		var problem sharedapi.ErrorModel
		require.NoError(t, json.Unmarshal(raw, &problem), string(raw))
		require.Equal(t, sharedapi.ErrorKeyInvalidRequest, problem.Key)
		require.Equal(t, tt.wantDetail, problem.Detail, tt.name)

		require.Equal(t, originalURL, avatarTestMe(t, client).AvatarURL, tt.name)
		require.Equal(t, originalFiles, avatarTestAvatarFiles(t, server), tt.name)
		status, _, currentBytes := avatarTestReadAvatar(t, client, originalURL)
		require.Equal(t, http.StatusOK, status, tt.name)
		require.True(t, bytes.Equal(originalBytes, currentBytes), tt.name)
	}
}

func TestAvatarRoutes_Integration_AccountDeletionCleansUpThePhoto(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "delete-photo@example.com", "Leaving Photo User")
	viewer := server.NewAuthenticatedClient(t, "still-here@example.com", "Still Here")

	png := avatarTestPNG(t, 2, 2, color.RGBA{R: 10, G: 200, B: 30, A: 255})
	status, body := avatarTestUploadStatus(t, client, "photo.png", png)
	require.Equal(t, http.StatusNoContent, status, string(body))
	avatarURL := avatarTestMe(t, client).AvatarURL
	require.Len(t, avatarTestAvatarFiles(t, server), 1)

	status, _, _ = avatarTestReadAvatar(t, viewer, avatarURL)
	require.Equal(t, http.StatusOK, status)

	resp := client.RequestJSON(t, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	status, _, _ = avatarTestReadAvatar(t, viewer, avatarURL)
	require.Equal(t, http.StatusNotFound, status)
	require.Empty(t, avatarTestAvatarFiles(t, server), "account deletion removes the local avatar file")
	var stored string
	require.NoError(t, server.Pool().QueryRow(t.Context(), "SELECT avatar_url FROM users WHERE id = $1::uuid", client.UserID).Scan(&stored))
	require.Empty(t, stored)
}

func TestAvatarRoutes_Integration_ExternalProviderURLStaysUntilReplacedOrCleared(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "external-photo@example.com", "External Photo User")
	const externalURL = "https://images.example.test/provider.png"
	_, err := server.Pool().Exec(t.Context(), "UPDATE users SET avatar_url = $2 WHERE id = $1::uuid", client.UserID, externalURL)
	require.NoError(t, err)

	require.Empty(t, cmp.Diff(externalURL, avatarTestMe(t, client).AvatarURL))
	status, body := avatarTestUploadStatus(t, client, "bad.png", []byte("not an image"))
	require.Equal(t, http.StatusUnprocessableEntity, status, string(body))
	require.Empty(t, cmp.Diff(externalURL, avatarTestMe(t, client).AvatarURL))
	require.Empty(t, avatarTestAvatarFiles(t, server))

	png := avatarTestPNG(t, 2, 2, color.RGBA{R: 50, G: 50, B: 200, A: 255})
	status, body = avatarTestUploadStatus(t, client, "photo.png", png)
	require.Equal(t, http.StatusNoContent, status, string(body))
	require.NotEqual(t, externalURL, avatarTestMe(t, client).AvatarURL)
	require.Len(t, avatarTestAvatarFiles(t, server), 1)

	resp := client.RequestRaw(t, http.MethodDelete, "/v1/me/avatar", nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.NoError(t, resp.Body.Close())
	require.Empty(t, avatarTestMe(t, client).AvatarURL)
	require.Empty(t, avatarTestAvatarFiles(t, server))
}

func TestAvatarRoutes_Integration_ConcurrentReplacementsKeepOneCurrentPhoto(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "concurrent-photo@example.com", "Concurrent User")

	status, body := avatarTestUploadStatus(t, client, "initial.png", avatarTestPNG(t, 2, 2, color.RGBA{R: 1, A: 255}))
	require.Equal(t, http.StatusNoContent, status, string(body))

	const replacers = 6
	type upload struct {
		payload     []byte
		contentType string
	}
	uploads := make([]upload, 0, replacers)
	for i := 0; i < replacers; i++ {
		var data []byte
		filename := "photo.png"
		if i%2 == 0 {
			data = avatarTestPNG(t, 2, 2, color.RGBA{R: uint8(20 + i), G: 100, A: 255})
		} else {
			data = avatarTestJPEG(t, 2, 2, color.RGBA{B: uint8(20 + i), G: 100, A: 255})
			filename = "photo.jpg"
		}
		payload, contentType := avatarTestMultipart(t, "file", filename, data)
		uploads = append(uploads, upload{payload: payload.Bytes(), contentType: contentType})
	}

	start := make(chan struct{})
	errs := make(chan error, replacers)
	var wg sync.WaitGroup
	for _, item := range uploads {
		wg.Add(1)
		go func(item upload) {
			defer wg.Done()
			<-start
			req, err := http.NewRequest(http.MethodPut, client.ServerURL()+"/v1/me/avatar", bytes.NewReader(item.payload))
			if err != nil {
				errs <- err
				return
			}
			req.Header.Set("Authorization", "Bearer "+client.SessionToken)
			req.Header.Set("Content-Type", item.contentType)
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				errs <- err
				return
			}
			defer func() { _ = resp.Body.Close() }()
			raw, readErr := io.ReadAll(resp.Body)
			if readErr != nil {
				errs <- readErr
				return
			}
			if resp.StatusCode != http.StatusNoContent {
				errs <- fmt.Errorf("status %d: %s", resp.StatusCode, string(raw))
			}
		}(item)
	}
	close(start)
	wg.Wait()
	close(errs)
	for err := range errs {
		require.NoError(t, err)
	}

	finalURL := avatarTestMe(t, client).AvatarURL
	finalID, err := uuid.Parse(strings.TrimPrefix(finalURL, "/v1/avatars/"))
	require.NoError(t, err)
	files := avatarTestAvatarFiles(t, server)
	require.Len(t, files, 1, "only the current upload keeps its file")
	require.True(t, strings.HasPrefix(files[0], finalID.String()+"."), files[0])

	status, _, downloaded := avatarTestReadAvatar(t, client, finalURL)
	require.Equal(t, http.StatusOK, status)
	_, _, err = image.DecodeConfig(bytes.NewReader(downloaded))
	require.NoError(t, err)
}

func TestAvatarRoutes_Integration_NormalizesDimensions(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	client := server.NewAuthenticatedClient(t, "dimensions-photo@example.com", "Dimensions User")
	png := avatarTestPNG(t, 1024, 256, color.RGBA{R: 30, G: 160, B: 220, A: 255})
	status, body := avatarTestUploadStatus(t, client, "wide.png", png)
	require.Equal(t, http.StatusNoContent, status, string(body))

	avatarURL := avatarTestMe(t, client).AvatarURL
	status, _, downloaded := avatarTestReadAvatar(t, client, avatarURL)
	require.Equal(t, http.StatusOK, status)
	config, format, err := image.DecodeConfig(bytes.NewReader(downloaded))
	require.NoError(t, err)
	require.Equal(t, "png", format)
	require.Equal(t, 512, config.Width)
	require.Equal(t, 128, config.Height)
}

func avatarTestJPEG(t *testing.T, width, height int, fill color.Color) []byte {
	t.Helper()

	img := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.Draw(img, img.Bounds(), &image.Uniform{C: fill}, image.Point{}, draw.Src)
	var out bytes.Buffer
	require.NoError(t, jpeg.Encode(&out, img, &jpeg.Options{Quality: 90}))

	return out.Bytes()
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

func avatarTestUploadStatus(t *testing.T, client *apitest.Client, filename string, data []byte) (int, []byte) {
	t.Helper()

	payload, contentType := avatarTestMultipart(t, "file", filename, data)
	resp := client.RequestRaw(t, http.MethodPut, "/v1/me/avatar", payload, apitest.WithHeader("Content-Type", contentType))
	defer func() { require.NoError(t, resp.Body.Close()) }()
	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)

	return resp.StatusCode, body
}

func avatarTestReadAvatar(t *testing.T, client *apitest.Client, avatarURL string) (int, http.Header, []byte) {
	t.Helper()

	resp := client.RequestRaw(t, http.MethodGet, avatarURL, nil)
	defer func() { require.NoError(t, resp.Body.Close()) }()
	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)

	return resp.StatusCode, resp.Header.Clone(), body
}

func avatarTestMe(t *testing.T, client *apitest.Client) meapi.MeResponseBody {
	t.Helper()

	var me meapi.MeResponseBody
	resp := client.RequestJSON(t, http.MethodGet, "/v1/me", nil, &me)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	return me
}

func avatarTestAvatarFiles(t *testing.T, server *apitest.Server) []string {
	t.Helper()

	entries, err := os.ReadDir(filepath.Join(server.UploadDir(), "avatars"))
	if os.IsNotExist(err) {
		return nil
	}
	require.NoError(t, err)
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		names = append(names, entry.Name())
	}

	return names
}
