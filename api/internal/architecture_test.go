package internal_test

import (
	"go/ast"
	"go/build/constraint"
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
		file, err := parser.ParseFile(fset, path, nil, parser.ParseComments)
		if err != nil {
			t.Errorf("%s: parse Go file: %v", path, err)
			continue
		}
		checkInterfaces(t, path, file)
		checkIntegrationDB(t, path, file)
	}
}

func checkInterfaces(t *testing.T, path string, file *ast.File) {
	p := filepath.ToSlash(path) // WalkDir paths are relative to the root (.).
	if !strings.HasPrefix(p, "service/") && !strings.HasPrefix(p, "gateway/") {
		return
	}
	for _, decl := range file.Decls {
		gen, ok := decl.(*ast.GenDecl)
		if !ok {
			continue
		}
		for _, spec := range gen.Specs {
			typeSpec, ok := spec.(*ast.TypeSpec)
			if !ok || !ast.IsExported(typeSpec.Name.Name) {
				continue
			}
			if _, ok := typeSpec.Type.(*ast.InterfaceType); ok && filepath.Base(path) != "interface.go" {
				t.Errorf("%s: exported interface %s must be declared in interface.go", path, typeSpec.Name.Name)
			}
		}
	}
}

func checkIntegrationDB(t *testing.T, path string, file *ast.File) {
	if !strings.HasSuffix(path, "_test.go") {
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

	var usesFixture, opensDB bool
	ast.Inspect(file, func(node ast.Node) bool {
		call, ok := node.(*ast.CallExpr)
		if !ok {
			return true
		}
		var packages []string
		var name string
		switch fun := ast.Unparen(call.Fun).(type) {
		case *ast.SelectorExpr:
			if pkg, ok := fun.X.(*ast.Ident); ok && pkg.Obj == nil {
				packages, name = imports[pkg.Name], fun.Sel.Name
			}
		case *ast.Ident:
			if fun.Obj == nil {
				packages, name = imports["."], fun.Name
			}
		}
		for _, pkg := range packages {
			switch pkg + "." + name {
			case "github.com/pl3lee/chipin/api/internal/testutil/postgres.NewPool",
				"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest.NewServer":
				usesFixture = true
			case "database/sql.Open", "database/sql.OpenDB",
				"github.com/jackc/pgx/v5.Connect", "github.com/jackc/pgx/v5.ConnectConfig",
				"github.com/jackc/pgx/v5/pgxpool.New", "github.com/jackc/pgx/v5/pgxpool.NewWithConfig",
				"github.com/jackc/pgx/v5/pgxpool.Connect", "github.com/jackc/pgx/v5/pgxpool.ConnectConfig":
				opensDB = true
			}
		}
		return true
	})
	if !usesFixture && !opensDB {
		return
	}
	expr, err := fileBuildConstraint(file)
	if err != nil {
		t.Errorf("%s: invalid build constraint: %v", path, err)
		return
	}
	if !requiresIntegration(expr) {
		t.Errorf("%s: database tests must require the integration build tag", path)
	} else if opensDB {
		t.Errorf("%s: integration tests must open Postgres through postgres.NewPool or apitest.NewServer", path)
	}
}

func fileBuildConstraint(file *ast.File) (constraint.Expr, error) {
	var legacy constraint.Expr
	for _, group := range file.Comments {
		if group.Pos() >= file.Package {
			break
		}
		for _, comment := range group.List {
			line := comment.Text
			if constraint.IsGoBuild(line) {
				return constraint.Parse(line)
			}
			if constraint.IsPlusBuild(line) {
				expr, err := constraint.Parse(line)
				if err != nil {
					return nil, err
				}
				if legacy == nil {
					legacy = expr
				} else {
					legacy = &constraint.AndExpr{X: legacy, Y: expr}
				}
			}
		}
	}
	return legacy, nil
}

func requiresIntegration(expr constraint.Expr) bool {
	if expr == nil {
		return false
	}
	tags := make(map[string]bool)
	expr.Eval(func(tag string) bool {
		tags[tag] = false
		return false
	})
	if _, ok := tags["integration"]; !ok {
		return false
	}

	var otherTags []string
	for tag := range tags {
		if tag != "integration" {
			otherTags = append(otherTags, tag)
		}
	}
	// Any satisfying assignment with integration disabled means it is optional.
	var canBuildWithoutIntegration func(int) bool
	canBuildWithoutIntegration = func(index int) bool {
		if index == len(otherTags) {
			return expr.Eval(func(tag string) bool { return tags[tag] })
		}
		tag := otherTags[index]
		tags[tag] = false
		if canBuildWithoutIntegration(index + 1) {
			return true
		}
		tags[tag] = true
		return canBuildWithoutIntegration(index + 1)
	}
	return !canBuildWithoutIntegration(0)
}
