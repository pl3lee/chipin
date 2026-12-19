package internal_test

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	pathpkg "path"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestArchitecture(t *testing.T) {
	root := "."
	files := make([]string, 0)
	err := filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !entry.IsDir() && strings.HasSuffix(path, ".go") {
			files = append(files, path)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	fset := token.NewFileSet()
	for _, path := range files {
		file, err := parser.ParseFile(fset, path, nil, parser.SkipObjectResolution)
		if err != nil {
			t.Errorf("%s: parse Go file: %v", path, err)
			continue
		}
		checkInterfaces(t, path, file)
		checkDirectPostgresOpen(t, path, file)
	}
}

func checkInterfaces(t *testing.T, path string, file *ast.File) {
	p := filepath.ToSlash(path)
	if !strings.HasPrefix(p, "service/") && !strings.HasPrefix(p, "gateway/") {
		return
	}
	if filepath.Base(path) == "interface.go" {
		return
	}
	isTest := strings.HasSuffix(path, "_test.go")
	for _, decl := range file.Decls {
		gen, ok := decl.(*ast.GenDecl)
		if !ok {
			continue
		}
		for _, spec := range gen.Specs {
			typeSpec, ok := spec.(*ast.TypeSpec)
			if !ok || (isTest && !typeSpec.Name.IsExported()) {
				continue
			}
			if _, ok := typeSpec.Type.(*ast.InterfaceType); ok {
				t.Errorf("%s: interface %s must be declared in interface.go", path, typeSpec.Name.Name)
			}
		}
	}
}

func checkDirectPostgresOpen(t *testing.T, path string, file *ast.File) {
	switch filepath.ToSlash(filepath.Dir(path)) {
	case "testutil/postgres", "transport/httpapi/apitest":
		return
	}
	imports := make(map[string][]string)
	for _, spec := range file.Imports {
		importPath, err := strconv.Unquote(spec.Path.Value)
		if err != nil {
			t.Errorf("%s: invalid import path: %v", path, err)
			continue
		}
		name := pathpkg.Base(importPath)
		if importPath == "github.com/jackc/pgx/v5" {
			name = "pgx"
		}
		if spec.Name != nil {
			name = spec.Name.Name
		}
		imports[name] = append(imports[name], importPath)
	}

	ast.Inspect(file, func(node ast.Node) bool {
		call, ok := node.(*ast.CallExpr)
		if !ok {
			return true
		}
		var packages []string
		var name string
		switch fun := ast.Unparen(call.Fun).(type) {
		case *ast.SelectorExpr:
			if pkg, ok := fun.X.(*ast.Ident); ok {
				packages, name = imports[pkg.Name], fun.Sel.Name
			}
		case *ast.Ident:
			packages, name = imports["."], fun.Name
		}
		for _, pkg := range packages {
			switch pkg + "." + name {
			case "database/sql.Open", "database/sql.OpenDB",
				"github.com/jackc/pgx/v5.Connect", "github.com/jackc/pgx/v5.ConnectConfig",
				"github.com/jackc/pgx/v5/pgxpool.New", "github.com/jackc/pgx/v5/pgxpool.NewWithConfig",
				"github.com/jackc/pgx/v5/pgxpool.Connect", "github.com/jackc/pgx/v5/pgxpool.ConnectConfig":
				t.Errorf("%s: direct Postgres opener %s.%s must be in testutil/postgres or transport/httpapi/apitest", path, pkg, name)
			}
		}
		return true
	})
}
